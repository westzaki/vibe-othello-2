#ifndef VIBE_OTHELLO_TOOLS_FULL_GAME_ARTIFACT_ARENA_CORE_H_
#define VIBE_OTHELLO_TOOLS_FULL_GAME_ARTIFACT_ARENA_CORE_H_

#include "vibe_othello/search/result.h"

#include <cstddef>
#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <vector>

namespace vibe_othello::tools::full_game_arena {

enum class EngineRole : std::uint8_t {
  candidate,
  baseline,
};

struct SearchTelemetry {
  EngineRole role = EngineRole::candidate;
  std::string side_to_move;
  int occupied_count = 0;
  int phase = 0;
  int completed_depth = 0;
  std::uint64_t elapsed_ns = 0;
  std::uint64_t engine_elapsed_ms = 0;
  std::int64_t timer_accounting_delta_ns = 0;
  search::SearchStats stats;
  bool exact = false;
  bool stopped = false;
  bool emergency_move = false;
  bool exact_handoff_used = false;
  bool exact_root_search = false;
  bool time_budget_applies = false;
  std::uint64_t time_budget_ns = 0;
};

struct TelemetrySummary {
  std::uint64_t search_calls = 0;
  std::uint64_t elapsed_ns = 0;
  std::uint64_t engine_elapsed_ms = 0;
  std::int64_t timer_accounting_delta_ns = 0;
  search::SearchStats stats;
  std::uint64_t incremental_eval_enabled_searches = 0;
  std::uint64_t stopped_searches = 0;
  std::uint64_t emergency_move_calls = 0;
  std::uint64_t exact_handoff_uses = 0;
  std::uint64_t exact_root_searches = 0;
  std::uint64_t exact_searches = 0;
  std::vector<std::uint64_t> completed_depths;
  std::vector<std::uint64_t> time_overshoot_ns;
};

struct PairGameResult {
  std::string opening_key;
  std::string side_assignment;
  double candidate_score = 0.0;
  int candidate_disc_diff = 0;
  bool failed = false;
  bool illegal = false;
};

struct PairObservation {
  std::string opening_key;
  double score = 0.0;
  int disc_diff_sum = 0;
  int games = 0;
  bool complete_color_swap = false;
  bool failed_or_illegal = false;
};

struct BootstrapInterval {
  double point_estimate = 0.0;
  double lower_95 = 0.0;
  double upper_95 = 0.0;
  std::size_t opening_pair_count = 0;
  std::size_t game_count = 0;
  std::uint64_t seed = 0;
  std::uint32_t samples = 0;
};

struct SanitySummary {
  bool paired_color_swap_complete = false;
  bool same_artifact_applicable = false;
  bool same_artifact_neutral = false;
  bool argument_order_complementary = false;
  int paired_disc_diff_sum = 0;
  std::size_t incomplete_pairs = 0;
};

struct StrengthGateSummary {
  bool eligible = false;
  std::vector<std::string> reasons;
};

[[nodiscard]] const char* engine_role_name(EngineRole role) noexcept;
[[nodiscard]] SearchTelemetry
make_search_telemetry(EngineRole role, std::string side_to_move, int occupied_count, int phase,
                      std::uint64_t elapsed_ns, std::int64_t timer_accounting_delta_ns,
                      bool exact_root_search, std::optional<std::uint64_t> time_budget_ns,
                      const search::SearchResult& result);
[[nodiscard]] TelemetrySummary summarize_telemetry(std::span<const SearchTelemetry> records);
[[nodiscard]] std::optional<double> events_per_second(std::uint64_t events,
                                                      std::uint64_t elapsed_ns) noexcept;
[[nodiscard]] double nearest_rank_percentile(std::span<const std::uint64_t> values,
                                             double percentile);
[[nodiscard]] std::vector<PairObservation>
make_pair_observations(std::span<const PairGameResult> games);
[[nodiscard]] BootstrapInterval paired_cluster_bootstrap(std::span<const PairObservation> pairs,
                                                         std::uint64_t seed, std::uint32_t samples);
[[nodiscard]] SanitySummary summarize_sanity(std::span<const PairObservation> pairs,
                                             bool same_artifact);
[[nodiscard]] bool argument_order_is_complementary(const BootstrapInterval& forward,
                                                   int forward_disc_diff_sum,
                                                   const BootstrapInterval& reverse,
                                                   int reverse_disc_diff_sum) noexcept;
[[nodiscard]] StrengthGateSummary evaluate_strength_gate(
    std::size_t failed_games, std::size_t illegal_games, std::size_t incomplete_pairs,
    std::size_t opening_pairs, std::size_t minimum_opening_pairs,
    std::size_t candidate_emergency_move_calls, std::size_t baseline_emergency_move_calls,
    bool candidate_telemetry_present, bool baseline_telemetry_present);

} // namespace vibe_othello::tools::full_game_arena

#endif // VIBE_OTHELLO_TOOLS_FULL_GAME_ARTIFACT_ARENA_CORE_H_
