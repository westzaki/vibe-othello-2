#include "../../src/search/endgame_policy_internal.h"
#include "search/endgame_positions.h"
#include "vibe_othello/board_core/board.h"
#include "vibe_othello/board_core/serialization.h"

#include <array>
#include <bit>
#include <catch2/catch_test_macros.hpp>
#include <optional>
#include <string_view>

namespace vibe_othello::search::internal {
namespace {

board_core::Position parse_position_or_fail(std::string_view text) {
  const std::optional<board_core::Position> position = board_core::parse_position(text);
  REQUIRE(position.has_value());
  return *position;
}

SearchResult solve_with_policy(board_core::Position position, SmallEndgamePolicy policy) {
  const std::uint8_t empties = empty_count(position);
  return solve_exact_endgame_with_small_endgame_policy(
      position, SearchLimits{.max_depth = Depth{0}},
      SearchOptions{.endgame =
                        EndgameSearchOptions{
                            .exact_endgame = true,
                            .endgame_exact_empties = empties,
                            .stability_mode = EndgameStabilityMode::off,
                        }},
      nullptr, policy);
}

SearchResult solve_with_policy(board_core::Position position, SmallEndgamePolicy policy,
                               bool use_endgame_tt, bool use_endgame_parity_ordering,
                               SearchLimits limits = SearchLimits{.max_depth = Depth{0}}) {
  const std::uint8_t empties = empty_count(position);
  TranspositionTable tt;
  return solve_exact_endgame_with_small_endgame_policy(
      position, limits,
      SearchOptions{
          .ordering =
              MoveOrderingOptions{
                  .use_endgame_parity_ordering = use_endgame_parity_ordering,
              },
          .endgame =
              EndgameSearchOptions{
                  .exact_endgame = true,
                  .use_endgame_tt = use_endgame_tt,
                  .endgame_exact_empties = empties,
                  .stability_mode = EndgameStabilityMode::off,
              },
      },
      use_endgame_tt ? &tt : nullptr, policy);
}

SearchResult solve_wld_with_policy(board_core::Position position, SmallEndgamePolicy policy,
                                   bool use_endgame_tt,
                                   SearchLimits limits = SearchLimits{.max_depth = Depth{0}}) {
  TranspositionTable tt;
  return solve_wld_endgame_with_small_endgame_policy(
      position, limits,
      SearchOptions{
          .ordering = MoveOrderingOptions{.use_endgame_parity_ordering = true},
          .endgame =
              EndgameSearchOptions{
                  .use_endgame_tt = use_endgame_tt,
                  .stability_mode = EndgameStabilityMode::off,
              },
          .mode = SearchMode::win_loss_draw,
      },
      use_endgame_tt ? &tt : nullptr, policy);
}

Score wld_from_exact_score(Score score) noexcept {
  if (score > 0) {
    return kWldWinScore;
  }
  if (score < 0) {
    return kWldLossScore;
  }
  return kWldDrawScore;
}

void require_wld_score(Score score) {
  REQUIRE((score == kWldLossScore || score == kWldDrawScore || score == kWldWinScore));
}

board_core::Move select_legal_move(board_core::Position position, std::size_t choice) {
  const board_core::Bitboard legal_moves = board_core::legal_moves(position);
  if (legal_moves == 0) {
    return board_core::make_pass();
  }

  std::array<board_core::Move, board_core::kSquareCount> moves{};
  std::size_t move_count = 0;
  for (int square_index = 0; square_index < board_core::kSquareCount; ++square_index) {
    const board_core::Square square = board_core::square_from_index(square_index);
    if ((legal_moves & board_core::bit(square)) != 0) {
      moves[move_count] = board_core::make_move(square);
      ++move_count;
    }
  }

  REQUIRE(move_count > 0);
  return moves[choice % move_count];
}

board_core::Position deterministic_playout_position(std::uint8_t target_empties, std::size_t seed) {
  board_core::Position position = board_core::initial_position();
  std::size_t ply = 0;
  while (empty_count(position) > target_empties) {
    REQUIRE_FALSE(board_core::is_terminal(position));
    const board_core::Move move = select_legal_move(position, seed + ply * 17 + (ply % 5) * 7);
    board_core::MoveDelta delta{};
    REQUIRE(board_core::apply_move(&position, move, &delta));
    if (move.kind == board_core::MoveKind::normal) {
      ++ply;
    }
  }
  REQUIRE(empty_count(position) == target_empties);
  return position;
}

board_core::Position generated_forced_pass_position(std::uint8_t target_empties) {
  for (std::size_t seed = 0; seed < 10000; ++seed) {
    const board_core::Position position = deterministic_playout_position(target_empties, seed);
    if (!board_core::is_terminal(position) && !board_core::has_legal_move(position)) {
      return position;
    }
  }
  FAIL("could not generate forced-pass small-empty position");
  return board_core::initial_position();
}

board_core::Position generated_multi_move_position(std::uint8_t target_empties) {
  for (std::size_t seed = 0; seed < 10000; ++seed) {
    const board_core::Position position = deterministic_playout_position(target_empties, seed);
    if (std::popcount(board_core::legal_moves(position)) > 1) {
      return position;
    }
  }
  FAIL("could not generate multi-move small-empty position");
  return board_core::initial_position();
}

void require_replayable_pv(board_core::Position position, Line pv) {
  for (std::uint8_t index = 0; index < pv.size; ++index) {
    board_core::MoveDelta delta{};
    REQUIRE(board_core::apply_move(&position, pv.moves[index], &delta));
  }
}

Score root_score_for_move(const SearchResult& result, board_core::Move move) {
  for (const RootMoveInfo& root_move : result.root_moves) {
    if (root_move.move == move) {
      return root_move.score;
    }
  }
  FAIL("root move was missing from comparison result");
  return 0;
}

const RootMoveInfo& root_info_for_move(const SearchResult& result, board_core::Move move) {
  for (const RootMoveInfo& root_move : result.root_moves) {
    if (root_move.move == move) {
      return root_move;
    }
  }
  FAIL("root move was missing from comparison result");
  return result.root_moves.front();
}

void require_exact_result(board_core::Position position, const SearchResult& result) {
  REQUIRE_FALSE(result.stopped);
  REQUIRE(result.exact);
  REQUIRE(result.bound == BoundType::exact);
  REQUIRE(result.nodes == result.stats.nodes);
  REQUIRE(result.stats.endgame_nodes == result.stats.nodes);
  REQUIRE(result.stats.eval_calls == 0);
  REQUIRE(result.stats.leaf_nodes == 0);
  require_replayable_pv(position, result.pv);

  for (const RootMoveInfo& root_move : result.root_moves) {
    REQUIRE(root_move.bound == BoundType::exact);
    REQUIRE(root_move.exact);
    REQUIRE_FALSE(root_move.selective);
    REQUIRE(root_move.pv.size > 0);
    REQUIRE(root_move.pv.moves[0] == root_move.move);
    require_replayable_pv(position, root_move.pv);
  }
}

void require_wld_result(board_core::Position position, const SearchResult& result) {
  REQUIRE_FALSE(result.stopped);
  REQUIRE(result.exact);
  REQUIRE(result.score_kind == ScoreKind::win_loss_draw);
  REQUIRE(result.bound == BoundType::exact);
  REQUIRE(result.nodes == result.stats.nodes);
  REQUIRE(result.stats.endgame_nodes == result.stats.nodes);
  REQUIRE(result.stats.eval_calls == 0);
  REQUIRE(result.stats.leaf_nodes == 0);
  require_wld_score(result.score);
  require_replayable_pv(position, result.pv);

  for (const RootMoveInfo& root_move : result.root_moves) {
    require_wld_score(root_move.score);
    REQUIRE(root_move.score_kind == ScoreKind::win_loss_draw);
    REQUIRE(root_move.bound == BoundType::exact);
    REQUIRE(root_move.exact);
    REQUIRE_FALSE(root_move.selective);
    REQUIRE(root_move.pv.size > 0);
    REQUIRE(root_move.pv.moves[0] == root_move.move);
    require_replayable_pv(position, root_move.pv);
  }
}

void require_wld_small_empty_path_matches_generic_and_exact(board_core::Position position,
                                                            bool use_endgame_tt) {
  const SearchResult specialized =
      solve_wld_with_policy(position, SmallEndgamePolicy::enabled, use_endgame_tt);
  const SearchResult generic =
      solve_wld_with_policy(position, SmallEndgamePolicy::generic_only, use_endgame_tt);
  const SearchResult exact =
      solve_with_policy(position, SmallEndgamePolicy::enabled, use_endgame_tt, true);

  require_wld_result(position, specialized);
  require_wld_result(position, generic);
  require_exact_result(position, exact);
  REQUIRE(specialized.score == generic.score);
  REQUIRE(specialized.score == wld_from_exact_score(exact.score));
  REQUIRE(specialized.completed_depth == generic.completed_depth);
  REQUIRE(specialized.best_move == generic.best_move);
  REQUIRE(specialized.root_moves.size() == generic.root_moves.size());
  REQUIRE(specialized.root_moves.size() == exact.root_moves.size());

  for (const RootMoveInfo& specialized_root_move : specialized.root_moves) {
    const RootMoveInfo& generic_root_move = root_info_for_move(generic, specialized_root_move.move);
    const RootMoveInfo& exact_root_move = root_info_for_move(exact, specialized_root_move.move);
    REQUIRE(specialized_root_move.score == generic_root_move.score);
    REQUIRE(specialized_root_move.score == wld_from_exact_score(exact_root_move.score));
    REQUIRE(specialized_root_move.bound == generic_root_move.bound);
    REQUIRE(specialized_root_move.exact == generic_root_move.exact);
    REQUIRE(specialized_root_move.selective == generic_root_move.selective);
  }
}

struct WldNodeRun {
  Score score = 0;
  Line pv{};
  SearchStats stats{};
  std::optional<TTEntry> wld_tt_entry;
  std::optional<TTEntry> exact_tt_entry;
};

WldNodeRun run_wld_node_with_window(board_core::Position position, Score alpha, Score beta,
                                    SmallEndgamePolicy small_endgame_policy) {
  TranspositionTable tt;
  SearchLimitState limit_state = initialize_limit_state(SearchLimits{});
  EndgameContext context{
      .position_state = make_search_position(position),
      .options = normalize_search_options(SearchOptions{
          .ordering = MoveOrderingOptions{.use_endgame_parity_ordering = true},
          .endgame =
              EndgameSearchOptions{
                  .use_endgame_tt = true,
                  .stability_mode = EndgameStabilityMode::off,
              },
          .mode = SearchMode::win_loss_draw,
      }),
      .transposition_table = &tt,
      .limit_state = &limit_state,
  };
  const std::uint8_t empties = empty_count(position);
  const SearchNodeResult result =
      wld_search_with_policy(&context, alpha, beta, empties, Ply{0}, small_endgame_policy);
  REQUIRE(result.is_complete());

  SearchStats probe_stats{};
  return WldNodeRun{
      .score = result.value().score,
      .pv = context.stack[0].pv,
      .stats = context.stats,
      .wld_tt_entry =
          tt.probe(context.position_state.key, TTEntryKind::exact_endgame_wld, &probe_stats),
      .exact_tt_entry =
          tt.probe(context.position_state.key, TTEntryKind::exact_endgame_score, &probe_stats),
  };
}

void require_small_empty_path_matches_generic(board_core::Position position) {
  const SearchResult small_empty = solve_with_policy(position, SmallEndgamePolicy::enabled);
  const SearchResult generic = solve_with_policy(position, SmallEndgamePolicy::generic_only);

  require_exact_result(position, small_empty);
  require_exact_result(position, generic);

  REQUIRE(small_empty.score == generic.score);
  REQUIRE(small_empty.completed_depth == generic.completed_depth);
  REQUIRE(small_empty.best_move == generic.best_move);
  REQUIRE(small_empty.best_move.has_value() == generic.best_move.has_value());
  REQUIRE(small_empty.exact == generic.exact);
  REQUIRE(small_empty.stopped == generic.stopped);
  REQUIRE(small_empty.pv == generic.pv);
  if (small_empty.best_move.has_value()) {
    REQUIRE(root_score_for_move(generic, *small_empty.best_move) == generic.score);
  }
  REQUIRE(small_empty.root_moves.size() == generic.root_moves.size());
  for (const RootMoveInfo& small_empty_root_move : small_empty.root_moves) {
    const RootMoveInfo& generic_root_move = root_info_for_move(generic, small_empty_root_move.move);
    REQUIRE(small_empty_root_move.score == generic_root_move.score);
    REQUIRE(small_empty_root_move.bound == generic_root_move.bound);
    REQUIRE(small_empty_root_move.exact == generic_root_move.exact);
    REQUIRE(small_empty_root_move.selective == generic_root_move.selective);
    REQUIRE(small_empty_root_move.pv == generic_root_move.pv);
  }
}

void require_shallow_small_empty_path_matches_generic(board_core::Position position) {
  const SearchResult shallow = solve_with_policy(position, SmallEndgamePolicy::enabled);
  const SearchResult generic = solve_with_policy(position, SmallEndgamePolicy::generic_only);

  require_exact_result(position, shallow);
  require_exact_result(position, generic);
  REQUIRE(shallow.score == generic.score);
  REQUIRE(shallow.completed_depth == generic.completed_depth);
  REQUIRE(shallow.root_moves.size() == generic.root_moves.size());
  if (shallow.best_move.has_value()) {
    REQUIRE(root_score_for_move(generic, *shallow.best_move) == generic.score);
  }
  for (const RootMoveInfo& root_move : shallow.root_moves) {
    REQUIRE(root_score_for_move(generic, root_move.move) == root_move.score);
  }
}

void require_best_move_uses_low_square_tie_break(const SearchResult& result) {
  if (!result.best_move.has_value()) {
    return;
  }

  for (const RootMoveInfo& root_move : result.root_moves) {
    if (root_move.score != result.score || root_move.move.kind != board_core::MoveKind::normal ||
        result.best_move->kind != board_core::MoveKind::normal) {
      continue;
    }
    REQUIRE(result.best_move->square.index <= root_move.move.square.index);
  }
}

TEST_CASE("small-empty exact path matches generic terminal positions",
          "[search][endgame][small_empty]") {
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/WWWWWWWW/WWWWWWWW/WWWWWWWW b"));
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "BBBBBBB./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"));
}

TEST_CASE("small-empty exact path matches generic one-empty forced move and pass",
          "[search][endgame][small_empty]") {
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "BBBBBBW./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"));
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "BBBBBWB./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"));
}

TEST_CASE("small-empty exact path matches generic generated positions",
          "[search][endgame][small_empty]") {
  require_small_empty_path_matches_generic(test_support::generated_endgame_position(2));
  require_small_empty_path_matches_generic(test_support::generated_endgame_position(3));
  require_small_empty_path_matches_generic(test_support::generated_endgame_position(4));
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "WWWWWWW./BBBBBW../BBWBWWWW/BBBBBWWB/BWBBWWWB/BBBWB.WW/BBBBBBWW/BBBWWWWW b"));
}

TEST_CASE("five-to-eight-empty shallow path matches generic exact root scores",
          "[search][endgame][small_empty][shallow]") {
  require_shallow_small_empty_path_matches_generic(test_support::generated_endgame_position(5));
  require_shallow_small_empty_path_matches_generic(test_support::generated_endgame_position(6));
  require_shallow_small_empty_path_matches_generic(test_support::generated_endgame_position(7));
  require_shallow_small_empty_path_matches_generic(test_support::generated_endgame_position(8));
  require_shallow_small_empty_path_matches_generic(generated_forced_pass_position(6));
}

TEST_CASE("specialized last-flip scoring removes terminal recursion",
          "[search][endgame][small_empty][last_flip]") {
  const board_core::Position position = test_support::generated_endgame_position(4);
  const SearchResult specialized = solve_with_policy(position, SmallEndgamePolicy::enabled);
  const SearchResult generic = solve_with_policy(position, SmallEndgamePolicy::generic_only);

  REQUIRE(specialized.score == generic.score);
  REQUIRE(specialized.stats.endgame_last_flip_solved > 0);
  REQUIRE(generic.stats.endgame_last_flip_solved == 0);
  REQUIRE(specialized.nodes < generic.nodes);
}

TEST_CASE("last-move flip count matches generic flips for every empty square",
          "[search][endgame][small_empty][last_flip]") {
  for (int square_index = 0; square_index < board_core::kSquareCount; ++square_index) {
    const board_core::Square empty = board_core::square_from_index(square_index);
    const board_core::Bitboard occupied = ~board_core::bit(empty);
    board_core::Bitboard pattern = 0x9e3779b97f4a7c15ULL ^ board_core::bit(empty);
    for (int sample = 0; sample < 64; ++sample) {
      pattern ^= pattern << 13;
      pattern ^= pattern >> 7;
      pattern ^= pattern << 17;
      const board_core::Position position{
          .player = pattern & occupied,
          .opponent = ~pattern & occupied,
          .side_to_move = board_core::Color::black,
      };

      REQUIRE(last_move_flip_count(position, empty) ==
              std::popcount(board_core::flips_for_move(position, empty)));
    }
  }
}

TEST_CASE("two-to-four-empty flip masks match generic flips",
          "[search][endgame][small_empty][flips]") {
  board_core::Bitboard state = 0xd1b54a32d192ed03ULL;
  for (int empty_count = 2; empty_count <= 4; ++empty_count) {
    for (int sample = 0; sample < 512; ++sample) {
      board_core::Bitboard empty_squares = 0;
      while (std::popcount(empty_squares) < empty_count) {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        empty_squares |= board_core::bit(
            board_core::square_from_index(static_cast<int>(state % board_core::kSquareCount)));
      }
      state ^= state << 13;
      state ^= state >> 7;
      state ^= state << 17;
      const board_core::Position position{
          .player = state & ~empty_squares,
          .opponent = ~state & ~empty_squares,
          .side_to_move = board_core::Color::black,
      };

      board_core::Bitboard remaining = empty_squares;
      while (remaining != 0) {
        const int square_index = std::countr_zero(remaining);
        remaining &= remaining - 1;
        const board_core::Square move = board_core::square_from_index(square_index);
        REQUIRE(small_empty_flips_for_move(position, move) ==
                board_core::flips_for_move(position, move));
      }
    }
  }
}

TEST_CASE("small-empty exact path matches generic forced-pass two, three, and four-empty positions",
          "[search][endgame][small_empty]") {
  require_small_empty_path_matches_generic(generated_forced_pass_position(2));
  require_small_empty_path_matches_generic(generated_forced_pass_position(3));
  require_small_empty_path_matches_generic(generated_forced_pass_position(4));
}

TEST_CASE("small-empty exact path matches generic terminal-with-empty position",
          "[search][endgame][small_empty]") {
  require_small_empty_path_matches_generic(parse_position_or_fail(
      "BBBBBBB./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"));
}

TEST_CASE("small-empty exact path preserves TT and parity independent scores",
          "[search][endgame][small_empty][tt][parity]") {
  const std::array<board_core::Position, 6> positions{
      parse_position_or_fail(
          "BBBBBBW./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"),
      parse_position_or_fail(
          "BBBBBWB./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"),
      test_support::generated_endgame_position(2),
      test_support::generated_endgame_position(3),
      test_support::generated_endgame_position(4),
      generated_forced_pass_position(3),
  };

  for (const board_core::Position position : positions) {
    const SearchResult baseline =
        solve_with_policy(position, SmallEndgamePolicy::enabled, false, false);
    const SearchResult with_tt =
        solve_with_policy(position, SmallEndgamePolicy::enabled, true, false);
    const SearchResult with_parity =
        solve_with_policy(position, SmallEndgamePolicy::enabled, false, true);

    require_exact_result(position, baseline);
    require_exact_result(position, with_tt);
    require_exact_result(position, with_parity);
    REQUIRE(with_tt.score == baseline.score);
    REQUIRE(with_parity.score == baseline.score);
    REQUIRE(with_tt.best_move == baseline.best_move);
    REQUIRE(with_parity.best_move == baseline.best_move);
  }
}

TEST_CASE("small-empty WLD path matches generic WLD and exact signs through eight empties",
          "[search][endgame][small_empty][wld][differential]") {
  for (const bool use_endgame_tt : {false, true}) {
    require_wld_small_empty_path_matches_generic_and_exact(
        parse_position_or_fail(
            "BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/WWWWWWWW/WWWWWWWW/WWWWWWWW b"),
        use_endgame_tt);
    require_wld_small_empty_path_matches_generic_and_exact(
        parse_position_or_fail(
            "BBBBBBW./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"),
        use_endgame_tt);
    require_wld_small_empty_path_matches_generic_and_exact(
        parse_position_or_fail(
            "BBBBBWB./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b"),
        use_endgame_tt);
    for (std::uint8_t empties = 2; empties <= 8; ++empties) {
      require_wld_small_empty_path_matches_generic_and_exact(
          test_support::generated_endgame_position(empties), use_endgame_tt);
    }
    require_wld_small_empty_path_matches_generic_and_exact(generated_forced_pass_position(6),
                                                           use_endgame_tt);
  }
}

TEST_CASE("small-empty WLD path reduces terminal recursion",
          "[search][endgame][small_empty][wld][last_flip]") {
  const board_core::Position position = test_support::generated_endgame_position(8);
  const SearchResult specialized =
      solve_wld_with_policy(position, SmallEndgamePolicy::enabled, false);
  const SearchResult generic =
      solve_wld_with_policy(position, SmallEndgamePolicy::generic_only, false);

  REQUIRE(specialized.score == generic.score);
  REQUIRE(specialized.stats.endgame_last_flip_solved > 0);
  REQUIRE(generic.stats.endgame_last_flip_solved == 0);
  REQUIRE(specialized.nodes < generic.nodes);
}

TEST_CASE("small-empty WLD path preserves WLD TT kind and alpha-beta bounds",
          "[search][endgame][small_empty][wld][tt][bounds]") {
  const board_core::Position position = generated_multi_move_position(6);
  const SearchResult exact = solve_with_policy(position, SmallEndgamePolicy::enabled);
  const Score expected_wld = wld_from_exact_score(exact.score);

  const WldNodeRun specialized_full =
      run_wld_node_with_window(position, kWldAlpha, kWldBeta, SmallEndgamePolicy::enabled);
  const WldNodeRun generic_full =
      run_wld_node_with_window(position, kWldAlpha, kWldBeta, SmallEndgamePolicy::generic_only);
  REQUIRE(specialized_full.score == expected_wld);
  REQUIRE(specialized_full.score == generic_full.score);
  REQUIRE(specialized_full.wld_tt_entry.has_value());
  REQUIRE_FALSE(specialized_full.exact_tt_entry.has_value());
  REQUIRE(specialized_full.wld_tt_entry->kind == TTEntryKind::exact_endgame_wld);
  REQUIRE(specialized_full.wld_tt_entry->score == expected_wld);
  REQUIRE(specialized_full.wld_tt_entry->bound == BoundType::exact);
  require_replayable_pv(position, specialized_full.pv);
  require_replayable_pv(position, generic_full.pv);

  const WldNodeRun specialized_lower = run_wld_node_with_window(
      position, static_cast<Score>(expected_wld - 1), expected_wld, SmallEndgamePolicy::enabled);
  const WldNodeRun generic_lower =
      run_wld_node_with_window(position, static_cast<Score>(expected_wld - 1), expected_wld,
                               SmallEndgamePolicy::generic_only);
  REQUIRE(specialized_lower.score == generic_lower.score);
  REQUIRE(specialized_lower.wld_tt_entry.has_value());
  REQUIRE_FALSE(specialized_lower.exact_tt_entry.has_value());
  REQUIRE(specialized_lower.wld_tt_entry->bound == BoundType::lower);
  require_wld_score(specialized_lower.wld_tt_entry->score);
  require_replayable_pv(position, specialized_lower.pv);

  const WldNodeRun specialized_upper = run_wld_node_with_window(
      position, expected_wld, static_cast<Score>(expected_wld + 1), SmallEndgamePolicy::enabled);
  const WldNodeRun generic_upper =
      run_wld_node_with_window(position, expected_wld, static_cast<Score>(expected_wld + 1),
                               SmallEndgamePolicy::generic_only);
  REQUIRE(specialized_upper.score == generic_upper.score);
  REQUIRE(specialized_upper.wld_tt_entry.has_value());
  REQUIRE_FALSE(specialized_upper.exact_tt_entry.has_value());
  REQUIRE(specialized_upper.wld_tt_entry->bound == BoundType::upper);
  require_wld_score(specialized_upper.wld_tt_entry->score);
  require_replayable_pv(position, specialized_upper.pv);
}

TEST_CASE("small-empty WLD path respects pre-search node limits",
          "[search][endgame][small_empty][wld][limits]") {
  const board_core::Position position = test_support::generated_endgame_position(8);
  const SearchLimits limits{.max_nodes = 1};
  const SearchResult specialized =
      solve_wld_with_policy(position, SmallEndgamePolicy::enabled, false, limits);
  const SearchResult generic =
      solve_wld_with_policy(position, SmallEndgamePolicy::generic_only, false, limits);

  REQUIRE(specialized.stopped);
  REQUIRE_FALSE(specialized.exact);
  REQUIRE(specialized.score_kind == ScoreKind::unavailable);
  REQUIRE(specialized.nodes == 1);
  REQUIRE(specialized.nodes == generic.nodes);
  REQUIRE(specialized.score_kind == generic.score_kind);
  REQUIRE(specialized.bound == generic.bound);
}

TEST_CASE("small-empty exact path keeps root tie-break deterministic",
          "[search][endgame][small_empty]") {
  const board_core::Position position = generated_multi_move_position(3);
  const SearchResult result = solve_with_policy(position, SmallEndgamePolicy::enabled);

  require_exact_result(position, result);
  REQUIRE(result.root_moves.size() > 1);
  require_best_move_uses_low_square_tie_break(result);
}

TEST_CASE("small-empty exact path marks final-node max-node interruption non-exact",
          "[search][endgame][small_empty][limits]") {
  const board_core::Position position = parse_position_or_fail(
      "BBBBBBW./BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB/BBBBBBBB b");
  const SearchResult result =
      solve_with_policy(position, SmallEndgamePolicy::enabled, false, true,
                        SearchLimits{.max_depth = Depth{0}, .max_nodes = 2});

  REQUIRE(result.stopped);
  REQUIRE_FALSE(result.exact);
  REQUIRE(result.bound == BoundType::lower);
  REQUIRE(result.best_move.has_value());
  REQUIRE(result.score == 64);
  REQUIRE(result.root_moves.size() == 1);
  REQUIRE(result.root_moves[0].exact);
  REQUIRE_FALSE(result.root_moves[0].selective);
}

} // namespace
} // namespace vibe_othello::search::internal
