#include "vibe_othello/board_core/board.h"
#include "vibe_othello/opponent/opponent.h"
#include "vibe_othello/search/evaluator.h"

#include <array>
#include <bit>
#include <catch2/catch_test_macros.hpp>

namespace vibe_othello::opponent {
namespace {

class DiscDiffEvaluator final : public search::Evaluator {
public:
  search::Score evaluate(const board_core::Position& position) const noexcept override {
    return static_cast<search::Score>(std::popcount(position.player) -
                                      std::popcount(position.opponent));
  }
};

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
  REQUIRE(first.complete_candidate_set);
  REQUIRE(first.candidate_count == 4);
  REQUIRE(first.move.has_value());
  REQUIRE((board_core::legal_moves(board_core::initial_position()) &
           board_core::bit(first.move->square)) != 0);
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
