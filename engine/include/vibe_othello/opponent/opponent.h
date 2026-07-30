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

enum class CornerPreference : std::uint8_t {
  none,
  searched_best,
  probabilistic,
};

struct SearchConfig {
  search::SearchLimits limits{};
  SearchPreset preset = SearchPreset::easy;
  std::uint8_t exact_endgame_empties = 0;
};

struct SelectionConfig {
  // Probability of choosing search rank 1 before the non-best weighted draw.
  // A resolved corner preference may override this draw.
  std::uint16_t best_move_probability_permille = 1000;
  // Zero means no absolute rank cap.
  std::uint8_t candidate_rank_limit = 1;
  // The top fraction eligible for selection, rounded up. Must be in [1, 1000].
  std::uint16_t candidate_percent_permille = 1000;
  CornerPreference corner_preference = CornerPreference::none;
  // Chance of promoting the highest search-ranked legal corner when corner
  // preference is probabilistic.
  std::uint16_t corner_preference_permille = 0;
  // Probability that a non-best draw ranks eligible candidates by immediate
  // flip count instead of search score.
  std::uint16_t flip_count_preference_permille = 0;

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

enum class RootAnalysisStatus : std::uint8_t {
  ok,
  invalid_config,
  search_failed,
};

struct RootAnalysisResult {
  RootAnalysisStatus status = RootAnalysisStatus::search_failed;
  search::SearchResult search;
  std::uint8_t candidate_count = 0;
  bool complete_candidate_set = false;
  bool exact_candidate_scores = false;
  bool probcut_enabled = false;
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
[[nodiscard]] bool is_valid(const SearchConfig& config) noexcept;
[[nodiscard]] bool is_valid(const SelectionConfig& config) noexcept;
[[nodiscard]] bool is_valid(const Config& config) noexcept;

[[nodiscard]] search::SearchOptions
search_options_for_config(const SearchConfig& config,
                          search::ProbCutRuntimeIdentityV1 runtime_identity = {}) noexcept;

// Analyze the root independently from CPU difficulty selection. Every legal
// root move is reported with an exact bound at the last completed depth. The
// caller owns the search session and may reuse the immutable result with more
// than one selection policy.
[[nodiscard]] RootAnalysisResult
analyze_root(search::SearchSession& session, board_core::Position position,
             const search::Evaluator& evaluator, const SearchConfig& config,
             search::ProbCutRuntimeIdentityV1 runtime_identity = {});

// Apply only CPU difficulty policy to an existing root analysis. The input is
// taken by value so callers may retain an analysis for additional selections;
// moving it avoids copying the root candidate report. A non-best choice fails
// closed to the search best move unless the analysis has a complete set of
// exact candidate scores.
[[nodiscard]] MoveResult select_move(board_core::Position position, RootAnalysisResult analysis,
                                     const SelectionConfig& config, std::uint64_t random_key);

// Convenience composition for CPU turns. It resolves the deterministic policy
// plan, runs root analysis with only the reporting strength that plan requires,
// and applies selection. When the result is known to be rank one before search,
// bounded sibling reports, or best-only exact-root reporting, are used when a
// reachable selective ProbCut depth does not require exact reports for every
// root move. Best-only exact root search retains the completed bounded search
// as a fallback and shares its total limits. random_key is caller-owned so
// browser, native Arena, and tests can reproduce the same choice.
[[nodiscard]] MoveResult choose_move(search::SearchSession& session, board_core::Position position,
                                     const search::Evaluator& evaluator, const Config& config,
                                     std::uint64_t random_key,
                                     search::ProbCutRuntimeIdentityV1 runtime_identity = {});

} // namespace vibe_othello::opponent

#endif // VIBE_OTHELLO_OPPONENT_OPPONENT_H_
