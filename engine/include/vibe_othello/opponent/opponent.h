#ifndef VIBE_OTHELLO_OPPONENT_OPPONENT_H_
#define VIBE_OTHELLO_OPPONENT_OPPONENT_H_

#include "vibe_othello/board_core/position.h"
#include "vibe_othello/search/evaluator.h"
#include "vibe_othello/search/production_probcut.h"
#include "vibe_othello/search/result.h"
#include "vibe_othello/search/search.h"
#include "vibe_othello/search/search_session.h"

#include <cstdint>
#include <optional>

namespace vibe_othello::opponent {

enum class SearchPreset : std::uint8_t {
  easy,
  normal,
  hard,
};

struct SearchConfig {
  search::SearchLimits limits{};
  SearchPreset preset = SearchPreset::easy;
  std::uint8_t exact_endgame_empties = 0;
};

struct SelectionConfig {
  // Exact probability of choosing rank 1 before the non-best weighted draw.
  std::uint16_t best_move_probability_permille = 1000;
  // Zero means no absolute rank cap.
  std::uint8_t candidate_rank_limit = 1;
  // The top fraction eligible for selection, rounded up. Must be in [1, 1000].
  std::uint16_t candidate_percent_permille = 1000;

  friend bool operator==(const SelectionConfig&, const SelectionConfig&) = default;
};

struct Config {
  SearchConfig search{};
  SelectionConfig selection{};
};

enum class MoveStatus : std::uint8_t {
  ok,
  invalid_config,
  search_failed,
};

struct MoveResult {
  MoveStatus status = MoveStatus::search_failed;
  std::optional<board_core::Move> move;
  search::SearchResult search;
  std::uint8_t selected_rank = 0;
  std::uint8_t candidate_count = 0;
  bool complete_candidate_set = false;
  bool probcut_enabled = false;
};

// Opponent search requires max_depth >= 1 so a non-terminal root can publish
// ranked legal candidates. Node and time limits may additionally bound it.
[[nodiscard]] bool is_valid(const Config& config) noexcept;

[[nodiscard]] search::SearchOptions
search_options_for_config(const SearchConfig& config,
                          search::ProbCutRuntimeIdentityV1 runtime_identity = {}) noexcept;

// Analyze every root move at the last completed depth, then choose a move using
// a deterministic rank-weighted policy. A searched-best corner is always
// preserved before difficulty noise is applied. When the deterministic
// selection draw resolves to rank one, bounded sibling reports are used when
// neither exact endgame nor a reachable selective ProbCut depth requires exact
// root reports. random_key is caller-owned so browser, native Arena, and tests
// can reproduce the same choice.
[[nodiscard]] MoveResult choose_move(search::SearchSession& session, board_core::Position position,
                                     const search::Evaluator& evaluator, const Config& config,
                                     std::uint64_t random_key,
                                     search::ProbCutRuntimeIdentityV1 runtime_identity = {});

} // namespace vibe_othello::opponent

#endif // VIBE_OTHELLO_OPPONENT_OPPONENT_H_
