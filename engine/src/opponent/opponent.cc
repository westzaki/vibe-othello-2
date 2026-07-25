#include "vibe_othello/opponent/opponent.h"

#include "vibe_othello/board_core/board.h"

#include <algorithm>
#include <bit>
#include <cstddef>
#include <limits>
#include <span>
#include <vector>

namespace vibe_othello::opponent {
namespace {

inline constexpr std::uint8_t kProductionInternalExactEndgameEmpties = 8;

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

} // namespace

bool is_valid(const Config& config) noexcept {
  const search::SearchLimits& limits = config.search.limits;
  // Opponent selection ranks a complete set of legal root moves. A depth-zero
  // iterative search only evaluates the root and cannot provide that set, even
  // when a node or time stop is present.
  if (limits.infinite || limits.max_depth < 1) {
    return false;
  }
  if (limits.max_time.count() < 0 || config.search.exact_endgame_empties > 60) {
    return false;
  }
  if (config.search.exact_endgame_empties != 0 && limits.max_nodes == 0 &&
      limits.max_time.count() == 0) {
    return false;
  }
  const SelectionConfig& selection = config.selection;
  return selection.best_move_probability_permille <= 1000 &&
         selection.candidate_rank_limit <= board_core::kSquareCount &&
         selection.candidate_percent_permille >= 1 && selection.candidate_percent_permille <= 1000;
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

MoveResult choose_move(search::SearchSession& session, board_core::Position position,
                       const search::Evaluator& evaluator, const Config& config,
                       std::uint64_t random_key,
                       search::ProbCutRuntimeIdentityV1 runtime_identity) {
  MoveResult output;
  if (!is_valid(config)) {
    output.status = MoveStatus::invalid_config;
    return output;
  }

  // Eligibility depends only on the legal candidate count, so resolving the
  // deterministic draw here cannot observe or change search scores.
  const std::size_t root_candidate_count = std::max<std::size_t>(
      1, static_cast<std::size_t>(std::popcount(board_core::legal_moves(position))));
  const std::size_t eligible_count =
      eligible_candidate_count(root_candidate_count, config.selection);
  const std::size_t preselected_index =
      select_candidate_index(eligible_count, config.selection, random_key);
  const bool selects_best_move = preselected_index == 0;
  search::SearchOptions options = search_options_for_config(config.search, runtime_identity);
  const bool root_exact_endgame = uses_root_exact_endgame(position, options);
  apply_root_position_policy(position, &options);
  const search::ResolvedProbCutConfigurationV1 probcut_configuration =
      search::resolve_probcut_configuration(options.probcut_options);
  const bool probcut_may_run =
      probcut_may_run_below_root(config.search.limits, probcut_configuration);
  if (selects_best_move && !root_exact_endgame && !probcut_may_run) {
    options.reporting.multi_pv = 1;
  }
  output.probcut_enabled = probcut_configuration.enabled();
  output.search =
      search::search_iterative(session, position, evaluator, config.search.limits, options);

  if (!output.search.best_move.has_value()) {
    if (board_core::is_terminal(position)) {
      output.status = MoveStatus::ok;
      return output;
    }
    output.status = MoveStatus::search_failed;
    return output;
  }

  std::vector<search::RootMoveInfo> candidates = output.search.root_moves;
  output.complete_candidate_set = has_complete_candidate_set(position, candidates);
  output.candidate_count = static_cast<std::uint8_t>(
      std::min<std::size_t>(std::numeric_limits<std::uint8_t>::max(), candidates.size()));
  // A searched-best corner is an obvious tactical opportunity at every play
  // level. Preserve it instead of applying artificial difficulty noise.
  if (selects_best_move || !output.complete_candidate_set || is_corner(*output.search.best_move)) {
    output.move = output.search.best_move;
    output.selected_rank = 1;
    output.status = MoveStatus::ok;
    return output;
  }

  std::sort(candidates.begin(), candidates.end(), root_move_less);
  const search::RootMoveInfo& selected = candidates[preselected_index];
  output.move = selected.move;
  output.selected_rank = static_cast<std::uint8_t>(preselected_index + 1);
  output.search.best_move = selected.move;
  output.search.score = selected.score;
  output.search.score_kind = selected.score_kind;
  output.search.bound = selected.bound;
  output.search.pv = selected.pv;
  output.search.exact = selected.exact;
  output.status = MoveStatus::ok;
  return output;
}

} // namespace vibe_othello::opponent
