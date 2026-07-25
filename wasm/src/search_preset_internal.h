#pragma once

#include "vibe_othello/opponent/opponent.h"
#include "vibe_othello_wasm/wasm_api.h"

#include <algorithm>
#include <bit>
#include <cstdint>

namespace vibe_othello::wasm_adapter::internal {

inline bool is_valid_search_preset(std::uint32_t preset) noexcept {
  return preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_EASY ||
         preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_NORMAL ||
         preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_HARD;
}

inline search::SearchOptions
search_options_for_preset(std::uint32_t preset, std::uint8_t exact_endgame_empties,
                          search::ProbCutRuntimeIdentityV1 runtime_identity = {}) noexcept {
  const opponent::SearchPreset engine_preset =
      preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_EASY     ? opponent::SearchPreset::easy
      : preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_NORMAL ? opponent::SearchPreset::normal
                                                         : opponent::SearchPreset::hard;
  search::SearchOptions options = opponent::search_options_for_config(
      opponent::SearchConfig{
          .preset = engine_preset,
          .exact_endgame_empties = exact_endgame_empties,
      },
      runtime_identity);
  // The legacy best-move API keeps best-only reporting. Opponent play uses the
  // engine policy directly and requests complete root candidates.
  options.reporting.multi_pv = 1;
  return options;
}

inline void apply_root_position_policy(board_core::Position position,
                                       search::SearchOptions* options) noexcept {
  const std::uint8_t root_exact_endgame_empties = options->endgame.root_exact_endgame_empties == 0
                                                      ? options->endgame.endgame_exact_empties
                                                      : options->endgame.root_exact_endgame_empties;
  const std::uint8_t empty_count = static_cast<std::uint8_t>(
      board_core::kSquareCount - std::popcount(board_core::occupied(position)));
  const bool uses_root_exact_endgame =
      options->endgame.exact_endgame && options->mode != search::SearchMode::win_loss_draw &&
      root_exact_endgame_empties != 0 && empty_count <= root_exact_endgame_empties;
  if (uses_root_exact_endgame) {
    options->probcut_options = {};
  }
}

} // namespace vibe_othello::wasm_adapter::internal
