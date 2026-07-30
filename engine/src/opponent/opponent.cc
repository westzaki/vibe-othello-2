#include "vibe_othello/opponent/opponent.h"

#include "vibe_othello/board_core/board.h"

#include <algorithm>
#include <bit>
#include <cstddef>
#include <limits>
#include <span>
#include <utility>
#include <vector>

namespace vibe_othello::opponent {
namespace {

inline constexpr std::uint8_t kProductionInternalExactEndgameEmpties = 8;
inline constexpr search::Depth kProductionRootExactFallbackDepth = 5;

class SplitMix64 {
public:
  explicit SplitMix64(std::uint64_t seed) : state_(seed) {}

  std::uint64_t bounded(std::uint64_t bound) noexcept {
    if (bound <= 1) {
      return 0;
    }
    const std::uint64_t threshold = (std::uint64_t{0} - bound) % bound;
    while (true) {
      const std::uint64_t value = next();
      if (value >= threshold) {
        return value % bound;
      }
    }
  }

private:
  std::uint64_t next() noexcept {
    std::uint64_t value = (state_ += UINT64_C(0x9e3779b97f4a7c15));
    value = (value ^ (value >> 30U)) * UINT64_C(0xbf58476d1ce4e5b9);
    value = (value ^ (value >> 27U)) * UINT64_C(0x94d049bb133111eb);
    return value ^ (value >> 31U);
  }

  std::uint64_t state_;
};

bool use_full_search_stack(SearchPreset preset) noexcept {
  return preset == SearchPreset::normal || preset == SearchPreset::hard;
}

bool uses_root_exact_endgame(board_core::Position position,
                             const search::SearchOptions& options) noexcept {
  const std::uint8_t root_exact_endgame_empties = options.endgame.root_exact_endgame_empties == 0
                                                      ? options.endgame.endgame_exact_empties
                                                      : options.endgame.root_exact_endgame_empties;
  const std::uint8_t empty_count = static_cast<std::uint8_t>(
      board_core::kSquareCount - std::popcount(board_core::occupied(position)));
  return options.endgame.exact_endgame && options.mode != search::SearchMode::win_loss_draw &&
         root_exact_endgame_empties != 0 && empty_count <= root_exact_endgame_empties;
}

void apply_root_position_policy(board_core::Position position,
                                search::SearchOptions* options) noexcept {
  if (uses_root_exact_endgame(position, *options)) {
    options->probcut_options = {};
  }
}

bool probcut_may_run_below_root(
    search::SearchLimits limits,
    const search::ResolvedProbCutConfigurationV1& configuration) noexcept {
  if (!configuration.enabled() || configuration.options.calibration_profile == nullptr) {
    return false;
  }

  const search::ProbCutOptionsV1& options = configuration.options;
  const std::span<const search::ProbCutDepthPairV1> depth_pairs =
      options.ordered_depth_pairs.empty() ? options.calibration_profile->validated_pair_order
                                          : options.ordered_depth_pairs;
  return std::any_of(depth_pairs.begin(), depth_pairs.end(), [&](const auto pair) {
    // A normal root move consumes one ply, so its deepest scout child is one
    // shallower than the requested root depth. Below that threshold ProbCut
    // cannot produce the selective bound that exact root reporting corrects.
    return pair.deep_depth >= options.minimum_depth && pair.deep_depth < limits.max_depth;
  });
}

bool root_move_less(const search::RootMoveInfo& left, const search::RootMoveInfo& right) noexcept {
  if (left.score != right.score) {
    return left.score > right.score;
  }
  if (left.move.kind != right.move.kind) {
    return left.move.kind == board_core::MoveKind::normal;
  }
  return left.move.kind == board_core::MoveKind::normal &&
         left.move.square.index < right.move.square.index;
}

bool is_corner(board_core::Move move) noexcept {
  if (move.kind != board_core::MoveKind::normal) {
    return false;
  }
  const int index = move.square.index;
  return index == 0 || index == 7 || index == 56 || index == 63;
}

bool has_legal_corner(board_core::Position position) noexcept {
  constexpr board_core::Bitboard kCorners = UINT64_C(0x8100000000000081);
  return (board_core::legal_moves(position) & kCorners) != 0;
}

bool is_valid(CornerPreference preference) noexcept {
  switch (preference) {
  case CornerPreference::none:
  case CornerPreference::searched_best:
  case CornerPreference::probabilistic:
    return true;
  }
  return false;
}

std::size_t eligible_candidate_count(std::size_t candidate_count,
                                     SelectionConfig selection) noexcept {
  const std::size_t percentile_count = std::max<std::size_t>(
      1, (candidate_count * selection.candidate_percent_permille + 999) / 1000);
  const std::size_t rank_count =
      selection.candidate_rank_limit == 0
          ? candidate_count
          : std::min<std::size_t>(candidate_count, selection.candidate_rank_limit);
  return std::min(percentile_count, rank_count);
}

std::size_t select_candidate_index(std::size_t eligible_count, SelectionConfig selection,
                                   std::uint64_t random_key) noexcept {
  if (eligible_count <= 1) {
    return 0;
  }

  SplitMix64 random{random_key};
  if (random.bounded(1000) < selection.best_move_probability_permille) {
    return 0;
  }

  // Excluding rank 1 keeps best_move_probability_permille exact. Remaining
  // candidates use descending triangular weights so plausible moves remain
  // more common than the weakest eligible move.
  const std::size_t non_best_count = eligible_count - 1;
  const std::uint64_t weight_sum =
      static_cast<std::uint64_t>(non_best_count) * (non_best_count + 1) / 2;
  std::uint64_t draw = random.bounded(weight_sum);
  for (std::size_t index = 1; index < eligible_count; ++index) {
    const std::uint64_t weight = eligible_count - index;
    if (draw < weight) {
      return index;
    }
    draw -= weight;
  }
  return eligible_count - 1;
}

bool has_complete_candidate_set(board_core::Position position,
                                const std::vector<search::RootMoveInfo>& candidates) noexcept {
  const int legal_count = std::popcount(board_core::legal_moves(position));
  if (legal_count == 0) {
    return candidates.size() == 1 && candidates.front().move.kind == board_core::MoveKind::pass;
  }
  if (candidates.size() != static_cast<std::size_t>(legal_count)) {
    return false;
  }
  board_core::Bitboard seen = 0;
  for (const search::RootMoveInfo& candidate : candidates) {
    if (candidate.move.kind != board_core::MoveKind::normal ||
        !board_core::is_valid_square_index(candidate.move.square.index)) {
      return false;
    }
    const board_core::Bitboard move_bit = board_core::bit(candidate.move.square);
    if ((seen & move_bit) != 0 || (board_core::legal_moves(position) & move_bit) == 0) {
      return false;
    }
    seen |= move_bit;
  }
  return true;
}

bool has_exact_candidate_scores(const std::vector<search::RootMoveInfo>& candidates) noexcept {
  return !candidates.empty() &&
         std::all_of(candidates.begin(), candidates.end(), [](const auto& candidate) {
           return candidate.bound == search::BoundType::exact;
         });
}

struct SelectionPlan {
  std::size_t eligible_count = 0;
  std::size_t preselected_index = 0;
  bool forces_corner = false;
  bool prefers_flip_count = false;
};

SelectionPlan make_selection_plan(board_core::Position position, SelectionConfig selection,
                                  std::uint64_t random_key) noexcept {
  const std::size_t root_candidate_count = std::max<std::size_t>(
      1, static_cast<std::size_t>(std::popcount(board_core::legal_moves(position))));
  const std::size_t eligible_count = eligible_candidate_count(root_candidate_count, selection);
  const std::size_t preselected_index =
      select_candidate_index(eligible_count, selection, random_key);
  SplitMix64 corner_random{random_key ^ UINT64_C(0xa0761d6478bd642f)};
  const bool prefers_corner = corner_random.bounded(1000) < selection.corner_preference_permille;
  SplitMix64 preference_random{random_key ^ UINT64_C(0xd1b54a32d192ed03)};
  return SelectionPlan{
      .eligible_count = eligible_count,
      .preselected_index = preselected_index,
      .forces_corner = selection.corner_preference == CornerPreference::probabilistic &&
                       prefers_corner && has_legal_corner(position),
      .prefers_flip_count =
          preference_random.bounded(1000) < selection.flip_count_preference_permille,
  };
}

bool selects_best_move(const SelectionPlan& plan) noexcept {
  return plan.preselected_index == 0;
}

} // namespace

bool is_valid(const SearchConfig& config) noexcept {
  const search::SearchLimits& limits = config.limits;
  // Root candidate analysis requires at least one completed search depth. A
  // depth-zero iterative search only evaluates the root and cannot provide the
  // legal candidate set, even when a node or time stop is present.
  if (limits.infinite || limits.max_depth < 1) {
    return false;
  }
  if (limits.max_time.count() < 0 || config.exact_endgame_empties > 60) {
    return false;
  }
  if (config.exact_endgame_empties != 0 && limits.max_nodes == 0 && limits.max_time.count() == 0) {
    return false;
  }
  return true;
}

bool is_valid(const SelectionConfig& config) noexcept {
  return config.best_move_probability_permille <= 1000 &&
         config.candidate_rank_limit <= board_core::kSquareCount &&
         config.candidate_percent_permille >= 1 && config.candidate_percent_permille <= 1000 &&
         is_valid(config.corner_preference) && config.corner_preference_permille <= 1000 &&
         config.flip_count_preference_permille <= 1000;
}

bool is_valid(const Config& config) noexcept {
  return is_valid(config.search) && is_valid(config.selection);
}

search::SearchOptions
search_options_for_config(const SearchConfig& config,
                          search::ProbCutRuntimeIdentityV1 runtime_identity) noexcept {
  const bool full = use_full_search_stack(config.preset);
  const std::uint8_t internal_exact_endgame_empties =
      full ? std::min(config.exact_endgame_empties, kProductionInternalExactEndgameEmpties)
           : config.exact_endgame_empties;
  search::SearchOptions options{
      .midgame =
          search::MidgameSearchOptions{
              .use_pvs = full,
              .use_aspiration = full,
              .use_iid = full,
              .use_midgame_tt = full,
          },
      .ordering =
          search::MoveOrderingOptions{
              .use_tt_best_move_ordering = full,
              .use_history = full,
              .use_killers = full,
              .use_midgame_mobility_ordering = full,
              .use_endgame_parity_ordering = true,
          },
      .endgame =
          search::EndgameSearchOptions{
              .exact_endgame = config.exact_endgame_empties != 0,
              .use_endgame_tt = full,
              .endgame_exact_empties = internal_exact_endgame_empties,
              .endgame_wld_empties = 0,
              .root_exact_endgame_empties = full ? config.exact_endgame_empties : std::uint8_t{0},
          },
      .reporting = search::SearchReportingOptions{.multi_pv = 0},
      .selective = search::SelectiveSearchOptionsV1{},
      .mode = search::SearchMode::move,
  };
  if (full) {
    options.probcut_options = search::production_probcut_configuration_v1(
                                  runtime_identity, options.mode, internal_exact_endgame_empties)
                                  .options;
  }
  return options;
}

namespace {

enum class RootReportingMode : std::uint8_t {
  exact_candidates,
  best_move,
};

RootAnalysisResult run_root_analysis(search::SearchSession& session, board_core::Position position,
                                     const search::Evaluator& evaluator, const SearchConfig& config,
                                     RootReportingMode reporting,
                                     search::ProbCutRuntimeIdentityV1 runtime_identity) {
  RootAnalysisResult output;
  if (!is_valid(config)) {
    output.status = RootAnalysisStatus::invalid_config;
    return output;
  }

  search::SearchOptions options = search_options_for_config(config, runtime_identity);
  const bool root_exact_endgame = uses_root_exact_endgame(position, options);
  apply_root_position_policy(position, &options);
  const search::ResolvedProbCutConfigurationV1 probcut_configuration =
      search::resolve_probcut_configuration(options.probcut_options);
  const bool probcut_may_run = probcut_may_run_below_root(config.limits, probcut_configuration);
  if (reporting == RootReportingMode::best_move && !probcut_may_run) {
    options.reporting.multi_pv = 1;
    if (root_exact_endgame) {
      options.endgame.root_exact_fallback_depth =
          std::min(config.limits.max_depth, kProductionRootExactFallbackDepth);
    }
  }
  output.probcut_enabled = probcut_configuration.enabled();
  output.search = search::search_iterative(session, position, evaluator, config.limits, options);

  const std::vector<search::RootMoveInfo>& candidates = output.search.root_moves;
  output.complete_candidate_set = has_complete_candidate_set(position, candidates);
  output.exact_candidate_scores =
      output.complete_candidate_set && has_exact_candidate_scores(candidates);
  output.candidate_count = static_cast<std::uint8_t>(
      std::min<std::size_t>(std::numeric_limits<std::uint8_t>::max(), candidates.size()));

  if (!output.search.best_move.has_value()) {
    if (board_core::is_terminal(position)) {
      output.status = RootAnalysisStatus::ok;
      return output;
    }
    output.status = RootAnalysisStatus::search_failed;
    return output;
  }
  output.status = RootAnalysisStatus::ok;
  return output;
}

MoveResult select_move_with_plan(board_core::Position position, RootAnalysisResult analysis,
                                 const SelectionConfig& config, const SelectionPlan& plan) {
  MoveResult output;
  output.search = std::move(analysis.search);
  output.probcut_enabled = analysis.probcut_enabled;
  switch (analysis.status) {
  case RootAnalysisStatus::invalid_config:
    output.status = MoveStatus::invalid_config;
    return output;
  case RootAnalysisStatus::search_failed:
    output.status = MoveStatus::search_failed;
    return output;
  case RootAnalysisStatus::ok:
    break;
  }

  if (!output.search.best_move.has_value()) {
    output.status = board_core::is_terminal(position) ? MoveStatus::ok : MoveStatus::search_failed;
    return output;
  }

  std::vector<search::RootMoveInfo> candidates = output.search.root_moves;
  output.complete_candidate_set = has_complete_candidate_set(position, candidates);
  output.candidate_count = static_cast<std::uint8_t>(
      std::min<std::size_t>(std::numeric_limits<std::uint8_t>::max(), candidates.size()));
  if (!output.complete_candidate_set) {
    output.move = output.search.best_move;
    output.selected_rank = 1;
    output.status = MoveStatus::ok;
    return output;
  }

  // Single-PV reporting can leave bounded sibling scores that are not safe to
  // sort as exact candidates. When no corner override resolved, retain the
  // search-owned best move directly.
  if (selects_best_move(plan) && !plan.forces_corner) {
    output.move = output.search.best_move;
    output.selected_rank = 1;
    output.status = MoveStatus::ok;
    return output;
  }
  if (!has_exact_candidate_scores(candidates)) {
    output.move = output.search.best_move;
    output.selected_rank = 1;
    output.status = MoveStatus::ok;
    return output;
  }

  std::sort(candidates.begin(), candidates.end(), root_move_less);
  std::size_t selected_index = 0;
  bool selected_corner = false;
  if (plan.forces_corner) {
    const auto eligible_end = candidates.begin() + static_cast<std::ptrdiff_t>(plan.eligible_count);
    const auto corner = std::find_if(candidates.begin(), eligible_end, [](const auto& candidate) {
      return is_corner(candidate.move);
    });
    if (corner != eligible_end) {
      selected_index = static_cast<std::size_t>(std::distance(candidates.begin(), corner));
      selected_corner = true;
    } else if (!selects_best_move(plan)) {
      selected_index = plan.preselected_index;
    }
  } else if (config.corner_preference == CornerPreference::searched_best &&
             is_corner(candidates.front().move)) {
    selected_index = 0;
  } else if (!selects_best_move(plan)) {
    selected_index = plan.preselected_index;
  }

  if (!selected_corner && selected_index != 0 && plan.prefers_flip_count) {
    std::vector<std::size_t> preference_order;
    preference_order.reserve(plan.eligible_count - 1);
    for (std::size_t index = 1; index < plan.eligible_count; ++index) {
      preference_order.push_back(index);
    }
    std::stable_sort(
        preference_order.begin(), preference_order.end(), [&](std::size_t left, std::size_t right) {
          const int left_flips =
              std::popcount(board_core::flips_for_move(position, candidates[left].move.square));
          const int right_flips =
              std::popcount(board_core::flips_for_move(position, candidates[right].move.square));
          return left_flips > right_flips;
        });
    selected_index = preference_order[plan.preselected_index - 1];
  }

  const search::RootMoveInfo& selected = candidates[selected_index];
  output.move = selected.move;
  output.selected_rank = static_cast<std::uint8_t>(selected_index + 1);
  output.search.best_move = selected.move;
  output.search.score = selected.score;
  output.search.score_kind = selected.score_kind;
  output.search.bound = selected.bound;
  output.search.pv = selected.pv;
  output.search.exact = selected.exact;
  output.status = MoveStatus::ok;
  return output;
}

} // namespace

RootAnalysisResult analyze_root(search::SearchSession& session, board_core::Position position,
                                const search::Evaluator& evaluator, const SearchConfig& config,
                                search::ProbCutRuntimeIdentityV1 runtime_identity) {
  return run_root_analysis(session, position, evaluator, config,
                           RootReportingMode::exact_candidates, runtime_identity);
}

MoveResult select_move(board_core::Position position, RootAnalysisResult analysis,
                       const SelectionConfig& config, std::uint64_t random_key) {
  if (!is_valid(config)) {
    MoveResult output;
    output.status = MoveStatus::invalid_config;
    return output;
  }
  return select_move_with_plan(position, std::move(analysis), config,
                               make_selection_plan(position, config, random_key));
}

MoveResult choose_move(search::SearchSession& session, board_core::Position position,
                       const search::Evaluator& evaluator, const Config& config,
                       std::uint64_t random_key,
                       search::ProbCutRuntimeIdentityV1 runtime_identity) {
  if (!is_valid(config)) {
    MoveResult output;
    output.status = MoveStatus::invalid_config;
    return output;
  }

  // Eligibility and human-style draws depend only on legal moves, configuration,
  // and the caller-owned key. Resolve them before search so rank-one turns can
  // avoid exact sibling re-searches without coupling selection to search scores.
  const SelectionPlan plan = make_selection_plan(position, config.selection, random_key);
  const RootReportingMode reporting = selects_best_move(plan) && !plan.forces_corner
                                          ? RootReportingMode::best_move
                                          : RootReportingMode::exact_candidates;
  RootAnalysisResult analysis =
      run_root_analysis(session, position, evaluator, config.search, reporting, runtime_identity);
  return select_move_with_plan(position, std::move(analysis), config.selection, plan);
}

} // namespace vibe_othello::opponent
