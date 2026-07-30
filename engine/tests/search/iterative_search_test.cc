#include "../../src/search/search_internal.h"
#include "vibe_othello/board_core/board.h"
#include "vibe_othello/board_core/serialization.h"
#include "vibe_othello/search/search.h"

#include <algorithm>
#include <array>
#include <bit>
#include <catch2/catch_test_macros.hpp>
#include <cstddef>
#include <initializer_list>
#include <optional>
#include <string_view>

namespace vibe_othello::search {
namespace {

constexpr board_core::Square square(int file, int rank) noexcept {
  return board_core::square_from_file_rank(file, rank);
}

class ConstantEvaluator final : public Evaluator {
public:
  explicit constexpr ConstantEvaluator(Score score) noexcept : score_(score) {}

  Score evaluate(const board_core::Position&) const noexcept override {
    ++calls;
    return score_;
  }

  mutable int calls = 0;

private:
  Score score_;
};

class DiscDifferenceEvaluator final : public Evaluator {
public:
  Score evaluate(const board_core::Position& position) const noexcept override {
    ++calls;
    return static_cast<Score>(std::popcount(position.player)) -
           static_cast<Score>(std::popcount(position.opponent));
  }

  mutable int calls = 0;
};

Score terminal_score(board_core::Position position) noexcept {
  return static_cast<Score>(std::popcount(position.player)) -
         static_cast<Score>(std::popcount(position.opponent));
}

class CornerPreferenceEvaluator final : public Evaluator {
public:
  Score evaluate(const board_core::Position& position) const noexcept override {
    ++calls;

    Score score = 0;
    if ((board_core::black_discs(position) & board_core::bit(square(0, 0))) != 0) {
      score += 100;
    }
    if ((board_core::white_discs(position) & board_core::bit(square(0, 0))) != 0) {
      score -= 100;
    }

    return position.side_to_move == board_core::Color::black ? score : static_cast<Score>(-score);
  }

  mutable int calls = 0;
};

void require_replayable_pv(board_core::Position position, Line pv) {
  for (std::uint8_t index = 0; index < pv.size; ++index) {
    board_core::MoveDelta delta{};
    REQUIRE(board_core::apply_move(&position, pv.moves[index], &delta));
  }
}

void require_replayable_root_pvs(board_core::Position position, const SearchResult& result) {
  for (const RootMoveInfo& root_move : result.root_moves) {
    REQUIRE(root_move.pv.size > 0);
    REQUIRE(root_move.pv.moves[0] == root_move.move);
    require_replayable_pv(position, root_move.pv);
  }
}

void require_same_final_result(const SearchResult& actual, const SearchResult& expected) {
  REQUIRE(actual.best_move == expected.best_move);
  REQUIRE(actual.score == expected.score);
  REQUIRE(actual.score_kind == expected.score_kind);
  REQUIRE(actual.bound == expected.bound);
  REQUIRE(actual.completed_depth == expected.completed_depth);
  REQUIRE(actual.pv == expected.pv);
  REQUIRE(actual.exact == expected.exact);
  REQUIRE(actual.stopped == expected.stopped);
}

void require_same_decision(const SearchResult& actual, const SearchResult& expected) {
  REQUIRE(actual.best_move == expected.best_move);
  REQUIRE(actual.score == expected.score);
  REQUIRE(actual.score_kind == expected.score_kind);
  REQUIRE(actual.bound == expected.bound);
  REQUIRE(actual.completed_depth == expected.completed_depth);
  REQUIRE(actual.exact == expected.exact);
  REQUIRE(actual.stopped == expected.stopped);
}

void require_basic_stats_invariants(const SearchResult& result) {
  REQUIRE(result.nodes == result.stats.nodes);
  REQUIRE(result.stats.root_moves_searched >= result.root_moves.size());
  REQUIRE(result.stats.leaf_nodes <= result.stats.nodes);
  REQUIRE(result.stats.eval_calls <= result.stats.leaf_nodes);
  REQUIRE(result.stats.terminal_nodes <= result.stats.nodes);
  REQUIRE(result.stats.pass_nodes <= result.stats.nodes);
  REQUIRE(result.stats.beta_cutoffs <= result.stats.nodes);
  REQUIRE(result.stats.alpha_updates <= result.stats.nodes);
  REQUIRE(result.stats.tt_hits <= result.stats.tt_probes);
  REQUIRE(result.stats.tt_stores <= result.stats.nodes);
  REQUIRE(result.stats.tt_cutoffs <= result.stats.tt_hits);
  REQUIRE(result.stats.tt_replacements <= result.stats.tt_stores);
  REQUIRE(result.stats.tt_bucket_conflicts <=
          result.stats.tt_stores + result.stats.tt_rejected_stores);
  REQUIRE(result.stats.tt_rejected_stores <= result.stats.nodes);
  REQUIRE(result.stats.tt_invalid_best_move_stores <= result.stats.nodes);
  REQUIRE(result.stats.pvs_researches <= result.stats.nodes);
  REQUIRE(result.stats.aspiration_fail_lows <= result.stats.nodes);
  REQUIRE(result.stats.aspiration_fail_highs <= result.stats.nodes);
  REQUIRE(result.stats.iid_searches <= result.stats.nodes);
  REQUIRE(result.stats.endgame_nodes <= result.stats.nodes);
  REQUIRE(result.stats.selective_cuts <= result.stats.nodes);
}

void require_root_move_set_matches(const SearchResult& actual, const SearchResult& expected) {
  REQUIRE(actual.root_moves.size() == expected.root_moves.size());
  for (const RootMoveInfo& expected_root_move : expected.root_moves) {
    bool found = false;
    for (const RootMoveInfo& actual_root_move : actual.root_moves) {
      if (actual_root_move.move == expected_root_move.move) {
        REQUIRE(actual_root_move.score == expected_root_move.score);
        REQUIRE(actual_root_move.score_kind == expected_root_move.score_kind);
        REQUIRE(actual_root_move.bound == expected_root_move.bound);
        REQUIRE(actual_root_move.depth == expected_root_move.depth);
        REQUIRE(actual_root_move.pv == expected_root_move.pv);
        REQUIRE(actual_root_move.exact == expected_root_move.exact);
        REQUIRE(actual_root_move.selective == expected_root_move.selective);
        found = true;
        break;
      }
    }
    REQUIRE(found);
  }
}

void require_root_move_scores_match(const SearchResult& actual, const SearchResult& expected) {
  REQUIRE(actual.root_moves.size() == expected.root_moves.size());
  for (const RootMoveInfo& expected_root_move : expected.root_moves) {
    bool found = false;
    for (const RootMoveInfo& actual_root_move : actual.root_moves) {
      if (actual_root_move.move == expected_root_move.move) {
        REQUIRE(actual_root_move.score == expected_root_move.score);
        REQUIRE(actual_root_move.score_kind == expected_root_move.score_kind);
        REQUIRE(actual_root_move.bound == expected_root_move.bound);
        REQUIRE(actual_root_move.depth == expected_root_move.depth);
        REQUIRE(actual_root_move.exact == expected_root_move.exact);
        REQUIRE(actual_root_move.selective == expected_root_move.selective);
        found = true;
        break;
      }
    }
    REQUIRE(found);
  }
}

board_core::Move select_legal_move(board_core::Position position, std::size_t choice) {
  const board_core::Bitboard legal_moves = board_core::legal_moves(position);
  REQUIRE(legal_moves != 0);

  std::array<board_core::Move, board_core::kSquareCount> moves{};
  std::size_t move_count = 0;
  for (int square_index = 0; square_index < board_core::kSquareCount; ++square_index) {
    const board_core::Square move_square = board_core::square_from_index(square_index);
    if ((legal_moves & board_core::bit(move_square)) != 0) {
      moves[move_count] = board_core::make_move(move_square);
      ++move_count;
    }
  }

  REQUIRE(move_count > 0);
  return moves[choice % move_count];
}

board_core::Position position_after_fixed_choices(std::initializer_list<std::size_t> choices) {
  board_core::Position position = board_core::initial_position();

  for (const std::size_t choice : choices) {
    const board_core::Move move = select_legal_move(position, choice);
    board_core::MoveDelta delta{};
    REQUIRE(board_core::apply_move(&position, move, &delta));
  }

  return position;
}

NodeCount fixed_depth_node_sum(board_core::Position position, Depth max_depth) {
  NodeCount nodes = 0;
  for (Depth depth = 1; depth <= max_depth; ++depth) {
    DiscDifferenceEvaluator evaluator;
    nodes += search_fixed_depth(position, evaluator, depth).nodes;
  }
  return nodes;
}

SearchOptions enable_aspiration(SearchOptions options) noexcept {
  options.midgame.use_aspiration = true;
  return options;
}

SearchOptions make_options(MidgameSearchOptions midgame = {},
                           MoveOrderingOptions ordering = {}) noexcept {
  return SearchOptions{.midgame = midgame, .ordering = ordering};
}

board_core::Position position_with_empties(int empties) noexcept {
  const board_core::Bitboard occupied = ~board_core::Bitboard{0} << empties;
  return board_core::Position{
      .player = occupied & 0x5555555555555555ULL,
      .opponent = occupied & 0xAAAAAAAAAAAAAAAAULL,
      .side_to_move = board_core::Color::black,
  };
}

board_core::Position parse_position_or_fail(std::string_view text) {
  const std::optional<board_core::Position> position = board_core::parse_position(text);
  REQUIRE(position.has_value());
  return *position;
}

void require_aspiration_matches_without(board_core::Position position, Depth depth,
                                        SearchOptions baseline_options) {
  DiscDifferenceEvaluator aspiration_evaluator;
  DiscDifferenceEvaluator baseline_evaluator;

  const SearchResult with_aspiration =
      search_iterative(position, aspiration_evaluator, SearchLimits{.max_depth = depth},
                       enable_aspiration(baseline_options));
  const SearchResult without_aspiration = search_iterative(
      position, baseline_evaluator, SearchLimits{.max_depth = depth}, baseline_options);

  require_same_decision(with_aspiration, without_aspiration);
  require_basic_stats_invariants(with_aspiration);
  require_root_move_scores_match(with_aspiration, without_aspiration);
  require_replayable_pv(position, with_aspiration.pv);
  require_replayable_root_pvs(position, with_aspiration);
}

TEST_CASE("iterative depth zero matches fixed-depth zero", "[search][iterative]") {
  ConstantEvaluator actual_evaluator{11};
  ConstantEvaluator expected_evaluator{11};

  const SearchResult actual = search_iterative(board_core::initial_position(), actual_evaluator,
                                               SearchLimits{.max_depth = Depth{0}});
  const SearchResult expected =
      search_fixed_depth(board_core::initial_position(), expected_evaluator, Depth{0});

  require_same_final_result(actual, expected);
  require_basic_stats_invariants(actual);
  REQUIRE(actual.stats == expected.stats);
  REQUIRE(actual.nodes == expected.nodes);
  REQUIRE(actual_evaluator.calls == expected_evaluator.calls);
}

TEST_CASE("iterative terminal root reports exact disc diff at shallow depths",
          "[search][iterative]") {
  constexpr board_core::Bitboard player = (board_core::Bitboard{1} << 40) - 1;
  constexpr board_core::Position terminal{
      .player = player,
      .opponent = ~player,
      .side_to_move = board_core::Color::black,
  };

  for (const Depth max_depth : {Depth{0}, Depth{1}}) {
    ConstantEvaluator evaluator{99};
    const SearchResult result =
        search_iterative(terminal, evaluator, SearchLimits{.max_depth = max_depth});

    REQUIRE_FALSE(result.best_move.has_value());
    REQUIRE(result.score == terminal_score(terminal));
    REQUIRE(result.score_kind == ScoreKind::exact_disc_diff);
    REQUIRE(result.exact);
    REQUIRE_FALSE(result.stopped);
    REQUIRE(evaluator.calls == 0);
  }
}

TEST_CASE("iterative negative max depth clamps to depth zero", "[search][iterative]") {
  ConstantEvaluator actual_evaluator{17};
  ConstantEvaluator expected_evaluator{17};

  const SearchResult actual = search_iterative(board_core::initial_position(), actual_evaluator,
                                               SearchLimits{.max_depth = Depth{-3}});
  const SearchResult expected =
      search_fixed_depth(board_core::initial_position(), expected_evaluator, Depth{0});

  require_same_final_result(actual, expected);
  require_basic_stats_invariants(actual);
  REQUIRE(actual.stats == expected.stats);
  REQUIRE(actual.nodes == expected.nodes);
}

TEST_CASE("iterative final result matches fixed-depth search", "[search][iterative]") {
  const std::array<board_core::Position, 3> positions{
      board_core::initial_position(),
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1}),
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0}),
  };

  for (const board_core::Position position : positions) {
    for (Depth depth = 1; depth <= 4; ++depth) {
      DiscDifferenceEvaluator actual_evaluator;
      DiscDifferenceEvaluator expected_evaluator;

      const SearchResult actual =
          search_iterative(position, actual_evaluator, SearchLimits{.max_depth = depth});
      const SearchResult expected = search_fixed_depth(position, expected_evaluator, depth);

      require_same_final_result(actual, expected);
      require_basic_stats_invariants(actual);
      require_root_move_set_matches(actual, expected);
      require_replayable_pv(position, actual.pv);
      require_replayable_root_pvs(position, actual);
      if (depth == 1) {
        REQUIRE(actual.nodes == fixed_depth_node_sum(position, depth));
        REQUIRE(actual.stats == expected.stats);
      }
    }
  }
}

TEST_CASE("iterative aspiration uses full-window search at depth one",
          "[search][iterative][aspiration]") {
  ConstantEvaluator aspiration_evaluator{100};
  ConstantEvaluator baseline_evaluator{100};

  const SearchResult with_aspiration = search_iterative(
      board_core::initial_position(), aspiration_evaluator, SearchLimits{.max_depth = Depth{1}},
      make_options(MidgameSearchOptions{.use_aspiration = true}));
  const SearchResult without_aspiration = search_iterative(
      board_core::initial_position(), baseline_evaluator, SearchLimits{.max_depth = Depth{1}});

  require_same_final_result(with_aspiration, without_aspiration);
  require_basic_stats_invariants(with_aspiration);
  require_root_move_set_matches(with_aspiration, without_aspiration);
  REQUIRE(with_aspiration.stats == without_aspiration.stats);
  REQUIRE(with_aspiration.nodes == without_aspiration.nodes);
}

TEST_CASE("midgame heuristics stop when the search horizon reaches exact endgame",
          "[search][iterative][endgame]") {
  SearchOptions options{.endgame = EndgameSearchOptions{
                            .exact_endgame = true,
                            .endgame_exact_empties = 8,
                        }};
  const internal::ResolvedSearchOptions resolved = internal::normalize_search_options(options);
  const board_core::Position position = position_with_empties(16);

  REQUIRE_FALSE(
      internal::search_horizon_reaches_internal_exact_endgame(position, Depth{7}, resolved));
  REQUIRE(internal::search_horizon_reaches_internal_exact_endgame(position, Depth{8}, resolved));
  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(position, Depth{8},
                                                                        resolved, Depth{2}));
  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(
      position_with_empties(15), Depth{8}, resolved, Depth{2}));
  REQUIRE(internal::search_horizon_reaches_internal_exact_endgame(position_with_empties(14),
                                                                  Depth{8}, resolved, Depth{2}));

  options.endgame.exact_endgame = false;
  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(
      position, Depth{8}, internal::normalize_search_options(options)));

  options.endgame.exact_endgame = true;
  options.endgame.endgame_exact_empties = 0;
  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(
      position, Depth{16}, internal::normalize_search_options(options)));

  options.endgame.endgame_exact_empties = 8;
  options.mode = SearchMode::win_loss_draw;
  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(
      position, Depth{8}, internal::normalize_search_options(options)));
}

TEST_CASE("midgame heuristic phase uses the internal exact threshold cap",
          "[search][iterative][endgame]") {
  const internal::ResolvedSearchOptions resolved =
      internal::normalize_search_options(SearchOptions{.endgame = EndgameSearchOptions{
                                                           .exact_endgame = true,
                                                           .endgame_exact_empties = 12,
                                                       }});

  REQUIRE_FALSE(internal::search_horizon_reaches_internal_exact_endgame(position_with_empties(19),
                                                                        Depth{10}, resolved));
  REQUIRE(internal::search_horizon_reaches_internal_exact_endgame(position_with_empties(18),
                                                                  Depth{10}, resolved));
}

TEST_CASE("killer ordering stops at the internal exact handoff boundary",
          "[search][iterative][killer][endgame]") {
  const board_core::Position position = parse_position_or_fail(
      "WWWWWB../.WWWBW../BBWBBW../BWWBB.W./BWBBBWW./BWBBB.W./.WWWWB../BW.WWWWW b");
  const board_core::Move move = select_legal_move(position, 0);
  const internal::ResolvedSearchOptions resolved = internal::normalize_search_options(SearchOptions{
      .ordering = MoveOrderingOptions{.use_killers = true},
      .endgame =
          EndgameSearchOptions{
              .exact_endgame = true,
              .endgame_exact_empties = 8,
          },
  });

  REQUIRE(internal::should_use_midgame_killer_ordering(position, Depth{7}, resolved));
  REQUIRE_FALSE(internal::should_use_midgame_killer_ordering(position, Depth{8}, resolved));

  DiscDifferenceEvaluator evaluator;
  internal::MidgameOrderingState hint_state;
  hint_state.killer_moves[0][0] = move;
  internal::SearchContext hint_context{
      .position_state = internal::make_search_position(position),
      .evaluator = evaluator,
      .options = resolved,
      .ordering_state = &hint_state,
  };
  hint_context.stack[0].legal_moves = board_core::legal_moves(position);

  const internal::MoveOrderingHints before_handoff = internal::build_midgame_ordering_hints(
      hint_context, std::nullopt, std::nullopt, Depth{7}, Ply{0});
  const internal::MoveOrderingHints at_handoff = internal::build_midgame_ordering_hints(
      hint_context, std::nullopt, std::nullopt, Depth{8}, Ply{0});
  REQUIRE(before_handoff.killer_moves[0] == move);
  REQUIRE(at_handoff.killer_moves[0] == board_core::make_pass());

  internal::MidgameOrderingState update_state;
  internal::SearchContext update_context{
      .position_state = internal::make_search_position(position),
      .evaluator = evaluator,
      .options = resolved,
      .ordering_state = &update_state,
  };
  internal::update_midgame_ordering_on_beta_cutoff(&update_context, move, Depth{8}, Ply{0});
  REQUIRE(update_state.killer_moves[0][0] == board_core::make_pass());
  internal::update_midgame_ordering_on_beta_cutoff(&update_context, move, Depth{7}, Ply{0});
  REQUIRE(update_state.killer_moves[0][0] == move);
}

TEST_CASE("killer handoff gate preserves the fixed-depth decision",
          "[search][iterative][killer][endgame]") {
  const board_core::Position position = parse_position_or_fail(
      "WWWWWB../.WWWBW../BBWBBW../BWWBB.W./BWBBBWW./BWBBB.W./.WWWWB../BW.WWWWW b");
  SearchOptions without_killers{
      .midgame =
          MidgameSearchOptions{
              .use_pvs = true,
              .use_midgame_tt = true,
          },
      .ordering =
          MoveOrderingOptions{
              .use_tt_best_move_ordering = true,
              .use_history = true,
              .use_midgame_mobility_ordering = true,
          },
      .endgame =
          EndgameSearchOptions{
              .exact_endgame = true,
              .use_endgame_tt = true,
              .endgame_exact_empties = 8,
          },
      .reporting = SearchReportingOptions{.multi_pv = 1},
  };
  SearchOptions with_killers = without_killers;
  with_killers.ordering.use_killers = true;
  SearchSession without_session;
  SearchSession with_session;
  DiscDifferenceEvaluator without_evaluator;
  DiscDifferenceEvaluator with_evaluator;

  const SearchResult without =
      search_fixed_depth(without_session, position, without_evaluator, Depth{8}, without_killers);
  const SearchResult with =
      search_fixed_depth(with_session, position, with_evaluator, Depth{8}, with_killers);

  require_same_final_result(with, without);
  require_root_move_scores_match(with, without);
  REQUIRE(with.stats == without.stats);
  REQUIRE(with.nodes == without.nodes);
}

TEST_CASE("root aspiration stops at the exact handoff boundary",
          "[search][iterative][aspiration][endgame]") {
  const board_core::Position position = parse_position_or_fail(
      "WWWWWWW./.WWWBW../BBWBWW../BWWWWWB./BWBBWBWB/BBBWB.BW/BBBBBB../BBBWWWWW b");
  auto run = [&](std::uint8_t exact_empties) {
    DiscDifferenceEvaluator evaluator;
    return search_iterative(position, evaluator, SearchLimits{.max_depth = Depth{2}},
                            SearchOptions{
                                .midgame = MidgameSearchOptions{.use_aspiration = true},
                                .endgame =
                                    EndgameSearchOptions{
                                        .exact_endgame = true,
                                        .endgame_exact_empties = exact_empties,
                                    },
                            });
  };

  const SearchResult before_handoff = run(7);
  const SearchResult at_handoff = run(8);

  REQUIRE(before_handoff.stats.aspiration_fail_lows + before_handoff.stats.aspiration_fail_highs >
          0);
  REQUIRE(at_handoff.stats.aspiration_fail_lows == 0);
  REQUIRE(at_handoff.stats.aspiration_fail_highs == 0);
}

TEST_CASE("IID searches decrease at the reduced-depth exact handoff boundary",
          "[search][iterative][iid][endgame]") {
  const board_core::Position position = parse_position_or_fail(
      "WWWWWWW./.WWWBW../BBWBWW../BWWWWWB./BWBBWBBB/BBBWB.B./BBWBBB../BW.WWWWW b");
  auto run = [&](std::uint8_t exact_empties) {
    DiscDifferenceEvaluator evaluator;
    return search_iterative(position, evaluator, SearchLimits{.max_depth = Depth{6}},
                            SearchOptions{
                                .midgame =
                                    MidgameSearchOptions{
                                        .use_aspiration = true,
                                        .use_iid = true,
                                    },
                                .endgame =
                                    EndgameSearchOptions{
                                        .exact_endgame = true,
                                        .endgame_exact_empties = exact_empties,
                                    },
                            });
  };

  const SearchResult before_handoff = run(7);
  const SearchResult at_handoff = run(8);

  REQUIRE(before_handoff.stats.iid_searches > 0);
  REQUIRE(at_handoff.stats.iid_searches < before_handoff.stats.iid_searches);
}

TEST_CASE("iterative aspiration preserves deterministic search results",
          "[search][iterative][aspiration]") {
  const std::array<board_core::Position, 3> positions{
      board_core::initial_position(),
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1}),
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0}),
  };
  const std::array<SearchOptions, 5> option_cases{
      SearchOptions{},
      make_options(MidgameSearchOptions{.use_pvs = true}),
      make_options(MidgameSearchOptions{.use_midgame_tt = true}),
      make_options({}, MoveOrderingOptions{.use_tt_best_move_ordering = true}),
      make_options(MidgameSearchOptions{.use_pvs = true, .use_midgame_tt = true},
                   MoveOrderingOptions{.use_tt_best_move_ordering = true}),
  };

  for (const board_core::Position& position : positions) {
    for (const SearchOptions& baseline_options : option_cases) {
      require_aspiration_matches_without(position, Depth{5}, baseline_options);
    }
  }
}

TEST_CASE("single-PV aspiration keeps bounded sibling reports",
          "[search][iterative][aspiration][pvs]") {
  const board_core::Position position =
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0});
  SearchOptions single_pv = make_options(MidgameSearchOptions{
      .use_pvs = true,
      .use_aspiration = true,
  });
  single_pv.reporting.multi_pv = 1;
  SearchOptions all_root = single_pv;
  all_root.reporting.multi_pv = 0;
  DiscDifferenceEvaluator single_pv_evaluator;
  DiscDifferenceEvaluator all_root_evaluator;

  const SearchResult single_pv_result = search_iterative(
      position, single_pv_evaluator, SearchLimits{.max_depth = Depth{5}}, single_pv);
  const SearchResult all_root_result =
      search_iterative(position, all_root_evaluator, SearchLimits{.max_depth = Depth{5}}, all_root);

  require_same_decision(single_pv_result, all_root_result);
  require_basic_stats_invariants(single_pv_result);
  REQUIRE(single_pv_result.root_moves.size() == all_root_result.root_moves.size());
  REQUIRE(std::any_of(
      single_pv_result.root_moves.begin(), single_pv_result.root_moves.end(),
      [](const RootMoveInfo& root_move) { return root_move.bound != BoundType::exact; }));
  REQUIRE(std::all_of(
      all_root_result.root_moves.begin(), all_root_result.root_moves.end(),
      [](const RootMoveInfo& root_move) { return root_move.bound == BoundType::exact; }));
  REQUIRE(single_pv_result.nodes < all_root_result.nodes);
}

TEST_CASE("deep midgame mobility ordering preserves deterministic decisions",
          "[search][iterative][move_ordering]") {
  const std::array<board_core::Position, 2> positions{
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1}),
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0}),
  };
  bool changed_node_count = false;
  for (const board_core::Position position : positions) {
    SearchOptions baseline = make_options(MidgameSearchOptions{.use_pvs = true});
    baseline.reporting.multi_pv = 1;
    SearchOptions mobility = baseline;
    mobility.ordering.use_midgame_mobility_ordering = true;
    DiscDifferenceEvaluator baseline_evaluator;
    DiscDifferenceEvaluator mobility_evaluator;

    const SearchResult baseline_result = search_iterative(
        position, baseline_evaluator, SearchLimits{.max_depth = Depth{6}}, baseline);
    const SearchResult mobility_result = search_iterative(
        position, mobility_evaluator, SearchLimits{.max_depth = Depth{6}}, mobility);

    require_same_decision(mobility_result, baseline_result);
    require_basic_stats_invariants(mobility_result);
    changed_node_count = changed_node_count || mobility_result.nodes != baseline_result.nodes;
  }
  REQUIRE(changed_node_count);
}

TEST_CASE("iterative aspiration counts fail-low and fail-high searches",
          "[search][iterative][aspiration]") {
  ConstantEvaluator fail_high_evaluator{100};
  ConstantEvaluator fail_low_evaluator{-100};

  const SearchResult fail_high = search_iterative(
      board_core::initial_position(), fail_high_evaluator, SearchLimits{.max_depth = Depth{2}},
      make_options(MidgameSearchOptions{.use_aspiration = true}));
  const SearchResult fail_low = search_iterative(
      board_core::initial_position(), fail_low_evaluator, SearchLimits{.max_depth = Depth{2}},
      make_options(MidgameSearchOptions{.use_aspiration = true}));

  require_basic_stats_invariants(fail_high);
  require_basic_stats_invariants(fail_low);
  REQUIRE(fail_high.stats.aspiration_fail_highs > 0);
  REQUIRE(fail_low.stats.aspiration_fail_lows > 0);
}

TEST_CASE("iterative searches previous best root move first", "[search][iterative]") {
  const board_core::Position position =
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1, 0, 2});
  CornerPreferenceEvaluator evaluator;

  const SearchResult depth_one = search_fixed_depth(position, evaluator, Depth{1});
  REQUIRE(depth_one.best_move.has_value());

  const SearchResult actual =
      search_iterative(position, evaluator, SearchLimits{.max_depth = Depth{2}});
  const SearchResult expected = search_fixed_depth(position, evaluator, Depth{2});

  require_same_final_result(actual, expected);
  require_basic_stats_invariants(actual);
  require_root_move_set_matches(actual, expected);
  REQUIRE_FALSE(actual.root_moves.empty());
  REQUIRE(actual.root_moves[0].move == *depth_one.best_move);
}

TEST_CASE("iterative TT best-move ordering preserves fixed-depth result", "[search][iterative]") {
  const board_core::Position position =
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1, 0, 2});
  DiscDifferenceEvaluator tt_evaluator;
  DiscDifferenceEvaluator no_tt_evaluator;

  const SearchResult actual =
      search_iterative(position, tt_evaluator, SearchLimits{.max_depth = Depth{4}},
                       make_options({}, MoveOrderingOptions{.use_tt_best_move_ordering = true}));
  const SearchResult expected =
      search_iterative(position, no_tt_evaluator, SearchLimits{.max_depth = Depth{4}});

  require_same_decision(actual, expected);
  require_basic_stats_invariants(actual);
  require_root_move_scores_match(actual, expected);
  require_replayable_pv(position, actual.pv);
  require_replayable_root_pvs(position, actual);
  REQUIRE(expected.stats.tt_probes == 0);
  REQUIRE(expected.stats.tt_hits == 0);
  REQUIRE(expected.stats.tt_stores == 0);
  REQUIRE(actual.stats.tt_probes > 0);
  REQUIRE(actual.stats.tt_hits > 0);
  REQUIRE(actual.stats.tt_stores > 0);
  REQUIRE(actual.stats.tt_cutoffs == 0);
}

TEST_CASE("iterative TT ordering is correctness-neutral across depths", "[search][iterative]") {
  const std::array<board_core::Position, 3> positions{
      board_core::initial_position(),
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1}),
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0}),
  };

  for (const board_core::Position position : positions) {
    for (Depth depth = 1; depth <= 5; ++depth) {
      DiscDifferenceEvaluator tt_evaluator;
      DiscDifferenceEvaluator no_tt_evaluator;

      const SearchResult with_tt = search_iterative(
          position, tt_evaluator, SearchLimits{.max_depth = depth},
          make_options({}, MoveOrderingOptions{.use_tt_best_move_ordering = true}));
      const SearchResult without_tt =
          search_iterative(position, no_tt_evaluator, SearchLimits{.max_depth = depth});

      require_same_decision(with_tt, without_tt);
      require_basic_stats_invariants(with_tt);
      require_root_move_scores_match(with_tt, without_tt);
      REQUIRE(with_tt.stats.tt_cutoffs == 0);
    }
  }
}

TEST_CASE("iterative midgame TT cutoffs preserve search decisions", "[search][iterative]") {
  DiscDifferenceEvaluator tt_evaluator;
  DiscDifferenceEvaluator no_tt_evaluator;

  const SearchResult with_tt = search_iterative(
      board_core::initial_position(), tt_evaluator, SearchLimits{.max_depth = Depth{5}},
      make_options(MidgameSearchOptions{.use_midgame_tt = true}));
  const SearchResult without_tt = search_iterative(board_core::initial_position(), no_tt_evaluator,
                                                   SearchLimits{.max_depth = Depth{5}});

  require_same_decision(with_tt, without_tt);
  require_basic_stats_invariants(with_tt);
  require_root_move_scores_match(with_tt, without_tt);
  require_replayable_pv(board_core::initial_position(), with_tt.pv);
  require_replayable_root_pvs(board_core::initial_position(), with_tt);
  REQUIRE(without_tt.stats.tt_probes == 0);
  REQUIRE(without_tt.stats.tt_hits == 0);
  REQUIRE(without_tt.stats.tt_stores == 0);
  REQUIRE(with_tt.stats.tt_probes > 0);
  REQUIRE(with_tt.stats.tt_hits > 0);
  REQUIRE(with_tt.stats.tt_stores > 0);
  REQUIRE(with_tt.stats.tt_cutoffs > 0);
}

TEST_CASE("iterative TT ordering and cutoff options are independent", "[search][iterative]") {
  const board_core::Position position = position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1});
  DiscDifferenceEvaluator baseline_evaluator;
  DiscDifferenceEvaluator ordering_evaluator;
  DiscDifferenceEvaluator cutoff_evaluator;
  DiscDifferenceEvaluator both_evaluator;

  const SearchResult baseline =
      search_iterative(position, baseline_evaluator, SearchLimits{.max_depth = Depth{5}});
  const SearchResult ordering_only =
      search_iterative(position, ordering_evaluator, SearchLimits{.max_depth = Depth{5}},
                       make_options({}, MoveOrderingOptions{.use_tt_best_move_ordering = true}));
  const SearchResult cutoff_only =
      search_iterative(position, cutoff_evaluator, SearchLimits{.max_depth = Depth{5}},
                       make_options(MidgameSearchOptions{.use_midgame_tt = true}));
  const SearchResult ordering_and_cutoff =
      search_iterative(position, both_evaluator, SearchLimits{.max_depth = Depth{5}},
                       make_options(MidgameSearchOptions{.use_midgame_tt = true},
                                    MoveOrderingOptions{.use_tt_best_move_ordering = true}));

  require_same_decision(ordering_only, baseline);
  require_same_decision(cutoff_only, baseline);
  require_same_decision(ordering_and_cutoff, baseline);
  require_basic_stats_invariants(ordering_only);
  require_basic_stats_invariants(cutoff_only);
  require_basic_stats_invariants(ordering_and_cutoff);
  require_root_move_scores_match(ordering_only, baseline);
  require_root_move_scores_match(cutoff_only, baseline);
  require_root_move_scores_match(ordering_and_cutoff, baseline);

  REQUIRE(baseline.stats.tt_probes == 0);
  REQUIRE(ordering_only.stats.tt_probes > 0);
  REQUIRE(ordering_only.stats.tt_cutoffs == 0);
  REQUIRE(cutoff_only.stats.tt_probes > 0);
  REQUIRE(cutoff_only.stats.tt_cutoffs > 0);
  REQUIRE(ordering_and_cutoff.stats.tt_probes > 0);
  REQUIRE(ordering_and_cutoff.stats.tt_cutoffs > 0);
}

TEST_CASE("iterative TT ordering handles depth zero pass and terminal roots",
          "[search][iterative]") {
  constexpr board_core::Position pass_position{
      .player = board_core::bit(square(1, 0)),
      .opponent = board_core::bit(square(0, 0)),
      .side_to_move = board_core::Color::black,
  };
  constexpr board_core::Bitboard terminal_player = (board_core::Bitboard{1} << 40) - 1;
  constexpr board_core::Position terminal{
      .player = terminal_player,
      .opponent = ~terminal_player,
      .side_to_move = board_core::Color::black,
  };

  const std::array<board_core::Position, 3> positions{
      board_core::initial_position(),
      pass_position,
      terminal,
  };

  for (const board_core::Position position : positions) {
    for (const Depth depth : {Depth{0}, Depth{3}}) {
      ConstantEvaluator tt_evaluator{5};
      ConstantEvaluator no_tt_evaluator{5};

      const SearchResult with_tt =
          search_iterative(position, tt_evaluator, SearchLimits{.max_depth = depth},
                           make_options(MidgameSearchOptions{.use_midgame_tt = true},
                                        MoveOrderingOptions{.use_tt_best_move_ordering = true}));
      const SearchResult without_tt =
          search_iterative(position, no_tt_evaluator, SearchLimits{.max_depth = depth});

      require_same_final_result(with_tt, without_tt);
      require_basic_stats_invariants(with_tt);
      require_root_move_set_matches(with_tt, without_tt);
    }
  }
}

TEST_CASE("iterative disables TT best-move ordering by default", "[search][iterative]") {
  DiscDifferenceEvaluator evaluator;

  const SearchResult result = search_iterative(board_core::initial_position(), evaluator,
                                               SearchLimits{.max_depth = Depth{3}});

  require_basic_stats_invariants(result);
  REQUIRE(result.stats.tt_probes == 0);
  REQUIRE(result.stats.tt_hits == 0);
  REQUIRE(result.stats.tt_stores == 0);
}

TEST_CASE("iterative killer and history ordering preserves search decisions",
          "[search][iterative]") {
  const std::array<board_core::Position, 3> positions{
      board_core::initial_position(),
      position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1}),
      position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1, 2, 0}),
  };
  const std::array<SearchOptions, 4> option_cases{
      make_options({}, MoveOrderingOptions{.use_history = true}),
      make_options({}, MoveOrderingOptions{.use_killers = true}),
      make_options({}, MoveOrderingOptions{.use_history = true, .use_killers = true}),
      make_options(MidgameSearchOptions{.use_pvs = true},
                   MoveOrderingOptions{.use_history = true, .use_killers = true}),
  };

  for (const board_core::Position& position : positions) {
    for (const SearchOptions& options : option_cases) {
      DiscDifferenceEvaluator ordering_evaluator;
      DiscDifferenceEvaluator baseline_evaluator;

      const SearchResult with_ordering = search_iterative(
          position, ordering_evaluator, SearchLimits{.max_depth = Depth{5}}, options);
      const SearchResult without_ordering =
          search_iterative(position, baseline_evaluator, SearchLimits{.max_depth = Depth{5}},
                           make_options(MidgameSearchOptions{
                               .use_pvs = options.midgame.use_pvs,
                           }));

      require_same_decision(with_ordering, without_ordering);
      require_basic_stats_invariants(with_ordering);
      require_root_move_scores_match(with_ordering, without_ordering);
      require_replayable_pv(position, with_ordering.pv);
      require_replayable_root_pvs(position, with_ordering);
    }
  }
}

TEST_CASE("iterative killer and history ordering is deterministic", "[search][iterative]") {
  const board_core::Position position = position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1});
  DiscDifferenceEvaluator first_evaluator;
  DiscDifferenceEvaluator second_evaluator;
  const SearchOptions options =
      make_options(MidgameSearchOptions{.use_pvs = true},
                   MoveOrderingOptions{.use_history = true, .use_killers = true});

  const SearchResult first =
      search_iterative(position, first_evaluator, SearchLimits{.max_depth = Depth{5}}, options);
  const SearchResult second =
      search_iterative(position, second_evaluator, SearchLimits{.max_depth = Depth{5}}, options);

  require_same_final_result(first, second);
  require_root_move_set_matches(first, second);
  REQUIRE(first.stats == second.stats);
}

TEST_CASE("iterative IID preserves search decisions across midgame TT modes",
          "[search][iterative][iid]") {
  const board_core::Position position = position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1});
  const std::array<SearchOptions, 8> option_cases{
      SearchOptions{},
      make_options(MidgameSearchOptions{.use_midgame_tt = true}),
      make_options({}, MoveOrderingOptions{.use_tt_best_move_ordering = true}),
      make_options(MidgameSearchOptions{.use_midgame_tt = true},
                   MoveOrderingOptions{.use_tt_best_move_ordering = true}),
      make_options(MidgameSearchOptions{.use_pvs = true}),
      make_options(MidgameSearchOptions{.use_pvs = true, .use_midgame_tt = true}),
      make_options(MidgameSearchOptions{.use_pvs = true},
                   MoveOrderingOptions{.use_tt_best_move_ordering = true}),
      make_options(MidgameSearchOptions{.use_pvs = true, .use_midgame_tt = true},
                   MoveOrderingOptions{.use_tt_best_move_ordering = true}),
  };

  for (const SearchOptions& baseline_options : option_cases) {
    SearchOptions iid_options = baseline_options;
    iid_options.midgame.use_iid = true;

    DiscDifferenceEvaluator baseline_evaluator;
    DiscDifferenceEvaluator iid_evaluator;
    const SearchResult baseline = search_iterative(
        position, baseline_evaluator, SearchLimits{.max_depth = Depth{5}}, baseline_options);
    const SearchResult with_iid =
        search_iterative(position, iid_evaluator, SearchLimits{.max_depth = Depth{5}}, iid_options);

    require_same_decision(with_iid, baseline);
    require_basic_stats_invariants(with_iid);
    require_root_move_scores_match(with_iid, baseline);
    require_replayable_pv(position, with_iid.pv);
    require_replayable_root_pvs(position, with_iid);
    REQUIRE(baseline.stats.iid_searches == 0);
  }
}

TEST_CASE("iterative IID starts shallow searches when no TT best move is available",
          "[search][iterative][iid]") {
  const board_core::Position position = position_after_fixed_choices({0, 1, 2, 3, 1, 0, 2, 1});
  DiscDifferenceEvaluator evaluator;

  const SearchResult result =
      search_iterative(position, evaluator, SearchLimits{.max_depth = Depth{5}},
                       make_options(MidgameSearchOptions{.use_iid = true}));

  require_basic_stats_invariants(result);
  require_replayable_pv(position, result.pv);
  require_replayable_root_pvs(position, result);
  REQUIRE(result.stats.iid_searches > 0);
}

TEST_CASE("iterative IID is deterministic", "[search][iterative][iid]") {
  const board_core::Position position = position_after_fixed_choices({3, 2, 1, 0, 2, 3, 0, 1});
  const SearchOptions options = make_options(
      MidgameSearchOptions{
          .use_pvs = true,
          .use_iid = true,
          .use_midgame_tt = true,
      },
      MoveOrderingOptions{
          .use_tt_best_move_ordering = true,
          .use_history = true,
          .use_killers = true,
      });
  DiscDifferenceEvaluator first_evaluator;
  DiscDifferenceEvaluator second_evaluator;

  const SearchResult first =
      search_iterative(position, first_evaluator, SearchLimits{.max_depth = Depth{5}}, options);
  const SearchResult second =
      search_iterative(position, second_evaluator, SearchLimits{.max_depth = Depth{5}}, options);

  require_same_final_result(first, second);
  require_root_move_set_matches(first, second);
  REQUIRE(first.stats == second.stats);
}

TEST_CASE("iterative IID respects max node cancellation", "[search][iterative][iid]") {
  DiscDifferenceEvaluator evaluator;

  const SearchResult result = search_iterative(board_core::initial_position(), evaluator,
                                               SearchLimits{.max_depth = Depth{5}, .max_nodes = 8},
                                               make_options(MidgameSearchOptions{.use_iid = true}));

  require_basic_stats_invariants(result);
  REQUIRE(result.stopped);
  REQUIRE(result.nodes <= 8);
}

TEST_CASE("iterative handles root pass like fixed-depth search", "[search][iterative]") {
  constexpr board_core::Position pass_position{
      .player = board_core::bit(square(1, 0)),
      .opponent = board_core::bit(square(0, 0)),
      .side_to_move = board_core::Color::black,
  };
  ConstantEvaluator actual_evaluator{7};
  ConstantEvaluator expected_evaluator{7};

  const SearchResult actual =
      search_iterative(pass_position, actual_evaluator, SearchLimits{.max_depth = Depth{3}});
  const SearchResult expected = search_fixed_depth(pass_position, expected_evaluator, Depth{3});

  require_same_final_result(actual, expected);
  require_basic_stats_invariants(actual);
  require_root_move_set_matches(actual, expected);
  require_replayable_root_pvs(pass_position, actual);
  REQUIRE(actual.nodes >= expected.nodes);
}

TEST_CASE("midgame pass depth semantics are controlled and default remains consuming",
          "[search][iterative][pass]") {
  constexpr board_core::Position pass_position{
      .player = board_core::bit(board_core::square_from_file_rank(1, 0)),
      .opponent = board_core::bit(board_core::square_from_file_rank(0, 0)),
      .side_to_move = board_core::Color::black,
  };
  DiscDifferenceEvaluator default_evaluator;
  DiscDifferenceEvaluator no_consume_evaluator;
  DiscDifferenceEvaluator deeper_evaluator;
  SearchOptions no_consume{};
  no_consume.midgame.pass_consumes_depth = false;
  SearchSession session;

  const SearchResult default_result =
      search_fixed_depth(pass_position, default_evaluator, Depth{3});
  const SearchResult no_consume_result =
      search_fixed_depth(session, pass_position, no_consume_evaluator, Depth{3}, no_consume);
  const SearchResult consuming_one_deeper =
      search_fixed_depth(pass_position, deeper_evaluator, Depth{4});

  REQUIRE(default_result.best_move == board_core::make_pass());
  REQUIRE(no_consume_result.best_move == board_core::make_pass());
  REQUIRE(no_consume_result.score == consuming_one_deeper.score);
  REQUIRE(no_consume_result.pv == consuming_one_deeper.pv);
}

TEST_CASE("iterative terminal root returns the fixed-depth exact result", "[search][iterative]") {
  constexpr board_core::Bitboard player = (board_core::Bitboard{1} << 40) - 1;
  constexpr board_core::Position terminal{
      .player = player,
      .opponent = ~player,
      .side_to_move = board_core::Color::black,
  };
  ConstantEvaluator actual_evaluator{99};
  ConstantEvaluator expected_evaluator{99};

  const SearchResult actual =
      search_iterative(terminal, actual_evaluator, SearchLimits{.max_depth = Depth{5}});
  const SearchResult expected = search_fixed_depth(terminal, expected_evaluator, Depth{5});

  require_same_final_result(actual, expected);
  require_basic_stats_invariants(actual);
  require_root_move_set_matches(actual, expected);
  REQUIRE(actual.exact);
  REQUIRE(actual.score == terminal_score(terminal));
  REQUIRE(actual.score_kind == ScoreKind::exact_disc_diff);
  REQUIRE(actual.nodes >= expected.nodes);
  REQUIRE(actual_evaluator.calls == 0);
}

} // namespace
} // namespace vibe_othello::search
