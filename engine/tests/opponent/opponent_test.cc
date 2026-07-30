#include "vibe_othello/board_core/board.h"
#include "vibe_othello/board_core/serialization.h"
#include "vibe_othello/opponent/opponent.h"
#include "vibe_othello/search/evaluator.h"

#include <algorithm>
#include <array>
#include <bit>
#include <catch2/catch_test_macros.hpp>
#include <initializer_list>
#include <optional>

namespace vibe_othello::opponent {
namespace {

class DiscDiffEvaluator final : public search::Evaluator {
public:
  search::Score evaluate(const board_core::Position& position) const noexcept override {
    return static_cast<search::Score>(std::popcount(position.player) -
                                      std::popcount(position.opponent));
  }
};

class ZeroEvaluator final : public search::Evaluator {
public:
  search::Score evaluate(const board_core::Position&) const noexcept override {
    return 0;
  }
};

class CornerEvaluator final : public search::Evaluator {
public:
  explicit CornerEvaluator(search::Score corner_weight = 100) : corner_weight_(corner_weight) {}

  search::Score evaluate(const board_core::Position& position) const noexcept override {
    constexpr board_core::Bitboard kCorners = board_core::bit(board_core::square_from_index(0)) |
                                              board_core::bit(board_core::square_from_index(7)) |
                                              board_core::bit(board_core::square_from_index(56)) |
                                              board_core::bit(board_core::square_from_index(63));
    return static_cast<search::Score>(
        corner_weight_ * (std::popcount(position.player & kCorners) -
                          std::popcount(position.opponent & kCorners)) +
        std::popcount(position.player) - std::popcount(position.opponent));
  }

private:
  search::Score corner_weight_;
};

constexpr search::ProbCutRuntimeIdentityV1 kReviewedProbCutIdentity{
    .evaluator_family = "pattern-v2-endgame-lite",
    .artifact_family = "pattern-v2-egaroucid-lv17-full-value-v1",
    .weights_checksum = "0xfe3d38f9",
    .score_scale = 100,
    .trained_phase_mask = search::kAllProbCutPhasesMask,
    .fallback_additive_through_phase = 9,
};

board_core::Position position_after_fixed_choices(std::initializer_list<std::size_t> choices) {
  board_core::Position position = board_core::initial_position();
  for (const std::size_t choice : choices) {
    board_core::Bitboard legal = board_core::legal_moves(position);
    REQUIRE(legal != 0);
    std::size_t remaining = choice % static_cast<std::size_t>(std::popcount(legal));
    while (remaining-- > 0) {
      legal &= legal - 1;
    }
    const board_core::Move move = board_core::make_move(
        board_core::square_from_index(static_cast<int>(std::countr_zero(legal))));
    board_core::MoveDelta delta{};
    REQUIRE(board_core::apply_move(&position, move, &delta));
  }
  return position;
}

Config depth_one_config(SelectionConfig selection) {
  return Config{
      .search =
          SearchConfig{
              .limits = search::SearchLimits{.max_depth = 1},
              .preset = SearchPreset::easy,
          },
      .selection = selection,
  };
}

} // namespace

TEST_CASE("opponent selection is deterministic and legal", "[opponent]") {
  DiscDiffEvaluator evaluator;
  search::SearchSession first_session;
  search::SearchSession second_session;
  const Config config = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 0,
      .candidate_rank_limit = 0,
      .candidate_percent_permille = 1000,
  });

  const MoveResult first = choose_move(first_session, board_core::initial_position(), evaluator,
                                       config, UINT64_C(0x123456789abcdef0));
  const MoveResult second = choose_move(second_session, board_core::initial_position(), evaluator,
                                        config, UINT64_C(0x123456789abcdef0));
  REQUIRE(first.status == MoveStatus::ok);
  REQUIRE(second.status == MoveStatus::ok);
  REQUIRE(first.move == second.move);
  REQUIRE(first.selected_rank == second.selected_rank);
  REQUIRE(first.selected_rank > 1);
  REQUIRE(first.complete_candidate_set);
  REQUIRE(first.candidate_count == 4);
  REQUIRE(first.move.has_value());
  REQUIRE((board_core::legal_moves(board_core::initial_position()) &
           board_core::bit(first.move->square)) != 0);
}

TEST_CASE("searched-best corner preference preserves a searched-best corner", "[opponent]") {
  const std::optional<board_core::Position> position = board_core::parse_position(
      "......../.....B../...WBBW./...BBB../...WWBW./..W..W../.W....W./........ b");
  REQUIRE(position.has_value());
  REQUIRE(std::popcount(board_core::legal_moves(*position)) > 1);

  CornerEvaluator evaluator;
  search::SearchSession session;
  const Config config = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 0,
      .candidate_rank_limit = 0,
      .candidate_percent_permille = 1000,
      .corner_preference = CornerPreference::searched_best,
  });
  const MoveResult result = choose_move(session, *position, evaluator, config, 0);

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.complete_candidate_set);
  REQUIRE(result.move.has_value());
  REQUIRE(result.move == result.search.best_move);
  REQUIRE(result.selected_rank == 1);
  REQUIRE((result.move->square.index == 0 || result.move->square.index == 7 ||
           result.move->square.index == 56 || result.move->square.index == 63));
}

TEST_CASE("full corner preference promotes a lower-ranked corner", "[opponent]") {
  const std::optional<board_core::Position> position = board_core::parse_position(
      "......../.....B../...WBBW./...BBB../...WWBW./..W..W../.W....W./........ b");
  REQUIRE(position.has_value());

  CornerEvaluator evaluator{-100};
  search::SearchSession session;
  const Config config = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 1000,
      .candidate_rank_limit = 0,
      .candidate_percent_permille = 1000,
      .corner_preference = CornerPreference::probabilistic,
      .corner_preference_permille = 1000,
  });
  const MoveResult result = choose_move(session, *position, evaluator, config, 0);

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.complete_candidate_set);
  REQUIRE(result.move.has_value());
  REQUIRE(result.selected_rank > 1);
  REQUIRE((result.move->square.index == 0 || result.move->square.index == 7 ||
           result.move->square.index == 56 || result.move->square.index == 63));
}

TEST_CASE("best-only strength does not prefer a lower-ranked corner", "[opponent]") {
  const std::optional<board_core::Position> position = board_core::parse_position(
      "......../.....B../...WBBW./...BBB../...WWBW./..W..W../.W....W./........ b");
  REQUIRE(position.has_value());

  CornerEvaluator evaluator{-100};
  search::SearchSession session;
  const Config config = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 1000,
      .candidate_rank_limit = 1,
      .candidate_percent_permille = 1000,
  });
  const MoveResult result = choose_move(session, *position, evaluator, config, 0);

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.move.has_value());
  REQUIRE(result.move == result.search.best_move);
  REQUIRE(result.selected_rank == 1);
  REQUIRE_FALSE((result.move->square.index == 0 || result.move->square.index == 7 ||
                 result.move->square.index == 56 || result.move->square.index == 63));
}

TEST_CASE("root analysis can be reused across independent difficulty selections", "[opponent]") {
  const board_core::Position position =
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0});
  REQUIRE_FALSE((board_core::legal_moves(position) & UINT64_C(0x8100000000000081)) != 0);

  ZeroEvaluator evaluator;
  search::SearchSession analysis_session;
  const SelectionConfig search_rank{
      .best_move_probability_permille = 0,
      .candidate_rank_limit = 0,
      .candidate_percent_permille = 1000,
      .corner_preference = CornerPreference::none,
      .flip_count_preference_permille = 0,
  };
  SelectionConfig flip_count = search_rank;
  flip_count.flip_count_preference_permille = 1000;

  const RootAnalysisResult analysis =
      analyze_root(analysis_session, position, evaluator, depth_one_config(search_rank).search);
  const MoveResult ranked = select_move(position, analysis, search_rank, 3);
  const MoveResult greedy = select_move(position, analysis, flip_count, 3);

  REQUIRE(analysis.status == RootAnalysisStatus::ok);
  REQUIRE(analysis.complete_candidate_set);
  REQUIRE(analysis.exact_candidate_scores);
  REQUIRE(ranked.status == MoveStatus::ok);
  REQUIRE(greedy.status == MoveStatus::ok);
  REQUIRE(ranked.move.has_value());
  REQUIRE(greedy.move.has_value());
  REQUIRE(ranked.move->square.index == 10);
  REQUIRE(greedy.move->square.index == 52);
  REQUIRE(std::popcount(board_core::flips_for_move(position, greedy.move->square)) == 3);
  REQUIRE(greedy.selected_rank == 6);
}

TEST_CASE("best-only opponent policy always publishes rank one", "[opponent]") {
  DiscDiffEvaluator evaluator;
  const Config config = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 1000,
      .candidate_rank_limit = 1,
      .candidate_percent_permille = 1000,
  });

  for (const std::uint64_t seed : std::array<std::uint64_t, 4>{0, 1, 2, 3}) {
    search::SearchSession session;
    const MoveResult result =
        choose_move(session, board_core::initial_position(), evaluator, config, seed);
    REQUIRE(result.status == MoveStatus::ok);
    REQUIRE(result.selected_rank == 1);
    REQUIRE(result.move == result.search.best_move);
  }
}

TEST_CASE("rank-one opponent draw skips exact sibling re-searches", "[opponent]") {
  const board_core::Position position =
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0});
  Config best_only = depth_one_config(SelectionConfig{
      .best_move_probability_permille = 760,
      .candidate_rank_limit = 0,
      .candidate_percent_permille = 1000,
  });
  best_only.search.limits.max_depth = 5;
  best_only.search.preset = SearchPreset::normal;

  DiscDiffEvaluator best_only_evaluator;
  DiscDiffEvaluator all_roots_evaluator;
  search::SearchSession best_only_session;
  search::SearchSession all_roots_session;
  const MoveResult optimized =
      choose_move(best_only_session, position, best_only_evaluator, best_only, 0);
  const search::SearchResult reference = search::search_iterative(
      all_roots_session, position, all_roots_evaluator, best_only.search.limits,
      search_options_for_config(best_only.search));

  REQUIRE(optimized.status == MoveStatus::ok);
  REQUIRE_FALSE(optimized.probcut_enabled);
  REQUIRE(optimized.selected_rank == 1);
  REQUIRE(optimized.move == reference.best_move);
  REQUIRE(optimized.search.score == reference.score);
  REQUIRE(optimized.search.completed_depth == reference.completed_depth);
  REQUIRE(optimized.complete_candidate_set);
  REQUIRE(optimized.candidate_count == reference.root_moves.size());
  REQUIRE(optimized.search.root_moves.size() == reference.root_moves.size());
  REQUIRE(std::any_of(optimized.search.root_moves.begin(), optimized.search.root_moves.end(),
                      [](const search::RootMoveInfo& root_move) {
                        return root_move.bound != search::BoundType::exact;
                      }));
  REQUIRE(std::all_of(reference.root_moves.begin(), reference.root_moves.end(),
                      [](const search::RootMoveInfo& root_move) {
                        return root_move.bound == search::BoundType::exact;
                      }));
  REQUIRE(optimized.search.nodes < reference.nodes);
}

TEST_CASE("rank-one opponent draw uses the fast path below ProbCut depth", "[opponent]") {
  const board_core::Position position =
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0});
  const Config config{
      .search =
          SearchConfig{
              .limits = search::SearchLimits{.max_depth = 5, .max_nodes = 1'000'000},
              .preset = SearchPreset::hard,
              .exact_endgame_empties = 8,
          },
      .selection = SelectionConfig{},
  };
  DiscDiffEvaluator optimized_evaluator;
  DiscDiffEvaluator reference_evaluator;
  search::SearchSession optimized_session;
  search::SearchSession reference_session;

  const MoveResult optimized = choose_move(optimized_session, position, optimized_evaluator, config,
                                           0, kReviewedProbCutIdentity);
  const search::SearchResult reference = search::search_iterative(
      reference_session, position, reference_evaluator, config.search.limits,
      search_options_for_config(config.search, kReviewedProbCutIdentity));

  REQUIRE(optimized.status == MoveStatus::ok);
  REQUIRE(optimized.probcut_enabled);
  REQUIRE(optimized.search.stats.probcut_attempts == 0);
  REQUIRE(reference.stats.probcut_attempts == 0);
  REQUIRE(optimized.move == reference.best_move);
  REQUIRE(std::any_of(optimized.search.root_moves.begin(), optimized.search.root_moves.end(),
                      [](const search::RootMoveInfo& root_move) {
                        return root_move.bound != search::BoundType::exact;
                      }));
  REQUIRE(std::all_of(reference.root_moves.begin(), reference.root_moves.end(),
                      [](const search::RootMoveInfo& root_move) {
                        return root_move.bound == search::BoundType::exact;
                      }));
  REQUIRE(optimized.search.nodes < reference.nodes);
}

TEST_CASE("rank-one opponent draw keeps exact sibling reports with ProbCut", "[opponent]") {
  const board_core::Position position =
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0});
  const Config config{
      .search =
          SearchConfig{
              .limits = search::SearchLimits{.max_depth = 8, .max_nodes = 1'000'000},
              .preset = SearchPreset::hard,
              .exact_endgame_empties = 8,
          },
      .selection = SelectionConfig{},
  };
  DiscDiffEvaluator evaluator;
  search::SearchSession session;

  const MoveResult result =
      choose_move(session, position, evaluator, config, 0, kReviewedProbCutIdentity);

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.probcut_enabled);
  REQUIRE(result.search.completed_depth == 8);
  REQUIRE(result.selected_rank == 1);
  REQUIRE(result.move == result.search.best_move);
  REQUIRE(result.complete_candidate_set);
  REQUIRE(result.search.stats.probcut_attempts > 0);
  REQUIRE(std::all_of(result.search.root_moves.begin(), result.search.root_moves.end(),
                      [](const search::RootMoveInfo& root_move) {
                        return root_move.bound == search::BoundType::exact;
                      }));
}

TEST_CASE("rank-one opponent exact root uses best-only reporting", "[opponent]") {
  const std::optional<board_core::Position> parsed = board_core::parse_position(
      "WWWWWWW./BBBBBW../BBWBWWWW/BBBBBWWB/BWBBWWWB/BBBWB.WW/BBBBBBWW/BBBWWWWW b");
  REQUIRE(parsed.has_value());
  const Config config{
      .search =
          SearchConfig{
              .limits = search::SearchLimits{.max_depth = 64, .max_nodes = 100'000},
              .preset = SearchPreset::normal,
              .exact_endgame_empties = 4,
          },
      .selection = SelectionConfig{},
  };
  DiscDiffEvaluator optimized_evaluator;
  DiscDiffEvaluator reference_evaluator;
  search::SearchSession optimized_session;
  search::SearchSession reference_session;

  const MoveResult result = choose_move(optimized_session, *parsed, optimized_evaluator, config, 0);
  const search::SearchResult reference =
      search::search_iterative(reference_session, *parsed, reference_evaluator,
                               config.search.limits, search_options_for_config(config.search));

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.selected_rank == 1);
  REQUIRE(result.move == result.search.best_move);
  REQUIRE(result.move == reference.best_move);
  REQUIRE(result.search.score == reference.score);
  REQUIRE(result.search.score_kind == search::ScoreKind::exact_disc_diff);
  REQUIRE(result.search.exact);
  REQUIRE_FALSE(result.complete_candidate_set);
  REQUIRE(result.candidate_count == 1);
  REQUIRE(result.search.root_moves.size() == 1);
  REQUIRE(result.search.root_moves[0].move == result.move);
  REQUIRE(result.search.root_moves[0].exact);
  REQUIRE(result.search.root_moves[0].bound == search::BoundType::exact);
  REQUIRE(result.search.stats.endgame_nodes < reference.stats.endgame_nodes);

  REQUIRE(reference.root_moves.size() > 1);
  REQUIRE(reference.root_moves[0].nodes > 0);
  const search::NodeCount fallback_nodes = result.search.nodes - result.search.stats.endgame_nodes;
  Config interrupted_config = config;
  interrupted_config.search.limits.max_nodes = fallback_nodes + 2 + reference.root_moves[0].nodes;
  search::SearchSession interrupted_session;
  DiscDiffEvaluator interrupted_evaluator;
  const MoveResult interrupted =
      choose_move(interrupted_session, *parsed, interrupted_evaluator, interrupted_config, 0);

  REQUIRE(interrupted.status == MoveStatus::ok);
  REQUIRE(interrupted.search.stopped);
  REQUIRE_FALSE(interrupted.search.exact);
  REQUIRE(interrupted.search.score_kind == search::ScoreKind::exact_disc_diff);
  REQUIRE(interrupted.search.stats.endgame_nodes == 2 + reference.root_moves[0].nodes);
  REQUIRE(interrupted.search.root_moves.size() == 1);
  REQUIRE(interrupted.search.root_moves[0] == reference.root_moves[0]);
  REQUIRE(interrupted.move == interrupted.search.root_moves[0].move);
}

TEST_CASE("interrupted rank-one exact root falls back to the completed depth-five move",
          "[opponent]") {
  const std::optional<board_core::Position> parsed = board_core::parse_position(
      "WWWWWB../.WWWBW../BBWBBW../BWWBB.W./BWBBBWW./BWBBB.W./.WWWWB../BW.WWWWW b");
  REQUIRE(parsed.has_value());
  const SearchConfig fallback_config{
      .limits = search::SearchLimits{.max_depth = 5},
      .preset = SearchPreset::normal,
      .exact_endgame_empties = 16,
  };
  search::SearchOptions fallback_options = search_options_for_config(fallback_config);
  fallback_options.endgame.exact_endgame = false;
  fallback_options.reporting.multi_pv = 1;
  fallback_options.probcut_options = {};
  DiscDiffEvaluator fallback_evaluator;
  search::SearchSession fallback_session;
  const search::SearchResult fallback = search::search_iterative(
      fallback_session, *parsed, fallback_evaluator, fallback_config.limits, fallback_options);
  REQUIRE_FALSE(fallback.stopped);
  REQUIRE(fallback.completed_depth == 5);
  REQUIRE(fallback.best_move.has_value());

  const board_core::Bitboard legal_moves = board_core::legal_moves(*parsed);
  const board_core::Move first_legal = board_core::make_move(
      board_core::square_from_index(static_cast<std::uint8_t>(std::countr_zero(legal_moves))));
  REQUIRE(fallback.best_move != first_legal);

  const Config config{
      .search =
          SearchConfig{
              .limits =
                  search::SearchLimits{
                      .max_depth = 5,
                      .max_nodes = fallback.nodes + 1,
                  },
              .preset = SearchPreset::normal,
              .exact_endgame_empties = 16,
          },
      .selection = SelectionConfig{},
  };
  DiscDiffEvaluator evaluator;
  search::SearchSession session;

  const MoveResult result = choose_move(session, *parsed, evaluator, config, 0);

  REQUIRE(result.status == MoveStatus::ok);
  REQUIRE(result.search.stopped);
  REQUIRE_FALSE(result.search.exact);
  REQUIRE(result.search.score_kind == search::ScoreKind::heuristic);
  REQUIRE(result.search.completed_depth == 5);
  REQUIRE(result.search.nodes == fallback.nodes + 1);
  REQUIRE(result.search.stats.endgame_nodes == 1);
  REQUIRE(result.move == fallback.best_move);
  REQUIRE(result.move != first_legal);
  REQUIRE(result.move == result.search.best_move);
  REQUIRE(result.selected_rank == 1);
}

TEST_CASE("opponent rejects malformed selection and unbounded search configs", "[opponent]") {
  Config config = depth_one_config(SelectionConfig{});
  config.selection.best_move_probability_permille = 1001;
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.search.limits = {};
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.search.limits = search::SearchLimits{.max_nodes = 10'000};
  REQUIRE_FALSE(is_valid(config));
  search::SearchSession node_only_session;
  DiscDiffEvaluator evaluator;
  REQUIRE(analyze_root(node_only_session, board_core::initial_position(), evaluator, config.search)
              .status == RootAnalysisStatus::invalid_config);
  REQUIRE(
      choose_move(node_only_session, board_core::initial_position(), evaluator, config, 0).status ==
      MoveStatus::invalid_config);

  config = depth_one_config(SelectionConfig{});
  config.search.limits = search::SearchLimits{.max_time = std::chrono::milliseconds{10}};
  REQUIRE_FALSE(is_valid(config));
  search::SearchSession time_only_session;
  REQUIRE(
      choose_move(time_only_session, board_core::initial_position(), evaluator, config, 0).status ==
      MoveStatus::invalid_config);

  config = depth_one_config(SelectionConfig{});
  config.search.exact_endgame_empties = 8;
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.search.limits.infinite = true;
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.selection.corner_preference = static_cast<CornerPreference>(255);
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.selection.corner_preference_permille = 1001;
  REQUIRE_FALSE(is_valid(config));

  config = depth_one_config(SelectionConfig{});
  config.selection.flip_count_preference_permille = 1001;
  REQUIRE_FALSE(is_valid(config));
  RootAnalysisResult analysis;
  analysis.status = RootAnalysisStatus::ok;
  REQUIRE(select_move(board_core::initial_position(), analysis, config.selection, 0).status ==
          MoveStatus::invalid_config);
}

TEST_CASE("full opponent presets reserve wider exact roots and all-root reporting", "[opponent]") {
  const SearchConfig config{
      .limits = search::SearchLimits{.max_depth = 64, .max_nodes = 10'000},
      .preset = SearchPreset::normal,
      .exact_endgame_empties = 14,
  };
  const search::SearchOptions options = search_options_for_config(config);
  REQUIRE(options.midgame.use_pvs);
  REQUIRE(options.endgame.endgame_exact_empties == 8);
  REQUIRE(options.endgame.root_exact_endgame_empties == 14);
  REQUIRE(options.reporting.multi_pv == 0);
}

} // namespace vibe_othello::opponent
