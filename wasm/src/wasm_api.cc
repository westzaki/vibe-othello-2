#include "vibe_othello_wasm/wasm_api.h"

#include "search_preset_internal.h"
#include "vibe_othello/board_core/board.h"
#include "vibe_othello/evaluation/pattern_artifact.h"
#include "vibe_othello/evaluation/phase_aware_evaluator.h"
#include "vibe_othello/opponent/opponent.h"
#include "vibe_othello/search/search.h"

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <memory>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

using vibe_othello::board_core::Bitboard;
using vibe_othello::board_core::Color;
using vibe_othello::board_core::Move;
using vibe_othello::board_core::MoveDelta;
using vibe_othello::board_core::MoveKind;
using vibe_othello::board_core::Position;
using vibe_othello::board_core::Square;

std::uint16_t
trained_phase_mask_for(const std::optional<std::vector<std::uint8_t>>& trained_phases) noexcept {
  if (!trained_phases.has_value()) {
    return 0;
  }
  std::uint16_t mask = 0;
  for (const std::uint8_t phase : *trained_phases) {
    mask |= static_cast<std::uint16_t>(std::uint16_t{1} << phase);
  }
  return mask;
}

constexpr vibe_othello::search::SearchSessionConfig wasm_search_session_config() noexcept {
  return vibe_othello::search::SearchSessionConfig{
      .profile = vibe_othello::search::SearchPlatformProfile::wasm,
      .transposition_table =
          vibe_othello::search::TranspositionTableConfig{
              .capacity = 8 * 1024 * 1024,
              .unit = vibe_othello::search::TranspositionTableCapacityUnit::bytes,
          },
  };
}

struct WasmEvaluationArtifact {
  explicit WasmEvaluationArtifact(vibe_othello::evaluation::LoadedPatternArtifactBytes artifact)
      : artifact_id(std::move(artifact.artifact_id)),
        pattern_set_id(std::move(artifact.pattern_set_id)),
        weights_checksum(std::move(artifact.weights_checksum)),
        score_scale(artifact.weights.score_scale()),
        trained_phase_mask(trained_phase_mask_for(artifact.trained_phases)),
        fallback_additive_through_phase(artifact.fallback_additive_through_phase),
        trained_phases(std::move(artifact.trained_phases)),
        evaluator(std::move(artifact.weights), std::move(artifact.feature_set), trained_phases,
                  artifact.fallback_additive_through_phase),
        search_session(wasm_search_session_config()) {}

  std::string artifact_id;
  std::string pattern_set_id;
  std::string weights_checksum;
  std::uint16_t score_scale;
  std::uint16_t trained_phase_mask;
  std::optional<std::uint8_t> fallback_additive_through_phase;
  std::optional<std::vector<std::uint8_t>> trained_phases;
  vibe_othello::evaluation::PhaseAwareEvaluator evaluator;
  vibe_othello::search::SearchSession search_session;
  bool retain_search_session = false;
};

struct SearchPresetRequest {
  std::uint32_t preset = VIBE_OTHELLO_WASM_SEARCH_PRESET_EASY;
  std::uint8_t exact_endgame_empties = 0;
};

vibe_othello::opponent::SearchPreset opponent_preset(std::uint32_t preset) noexcept {
  if (preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_EASY) {
    return vibe_othello::opponent::SearchPreset::easy;
  }
  if (preset == VIBE_OTHELLO_WASM_SEARCH_PRESET_NORMAL) {
    return vibe_othello::opponent::SearchPreset::normal;
  }
  return vibe_othello::opponent::SearchPreset::hard;
}

vibe_othello::search::ProbCutRuntimeIdentityV1
runtime_identity(const WasmEvaluationArtifact& artifact) {
  return vibe_othello::search::ProbCutRuntimeIdentityV1{
      .evaluator_family = artifact.pattern_set_id,
      .artifact_family = artifact.artifact_id,
      .weights_checksum = artifact.weights_checksum,
      .score_scale = artifact.score_scale,
      .trained_phase_mask = artifact.trained_phase_mask,
      .fallback_additive_through_phase = artifact.fallback_additive_through_phase,
  };
}

using ArtifactRegistry = std::unordered_map<uintptr_t, std::unique_ptr<WasmEvaluationArtifact>>;

ArtifactRegistry& artifact_registry() {
  static ArtifactRegistry registry;
  return registry;
}

uintptr_t allocate_artifact_handle(std::unique_ptr<WasmEvaluationArtifact> artifact) {
  ArtifactRegistry& registry = artifact_registry();
  static uintptr_t next_handle = 1;

  const uintptr_t start = next_handle;
  do {
    const uintptr_t handle = next_handle;
    ++next_handle;
    if (next_handle == 0) {
      next_handle = 1;
    }

    if (!registry.contains(handle)) {
      registry.emplace(handle, std::move(artifact));
      return handle;
    }
  } while (next_handle != start);

  return 0;
}

WasmEvaluationArtifact* find_artifact(uintptr_t eval_handle) {
  if (eval_handle == 0) {
    return nullptr;
  }

  ArtifactRegistry& registry = artifact_registry();
  const auto it = registry.find(eval_handle);
  if (it == registry.end()) {
    return nullptr;
  }
  return it->second.get();
}

constexpr uint8_t to_wasm_side(Color color) noexcept {
  return color == Color::black ? VIBE_OTHELLO_WASM_SIDE_BLACK : VIBE_OTHELLO_WASM_SIDE_WHITE;
}

constexpr bool is_valid_wasm_side(uint8_t side_to_move) noexcept {
  return side_to_move == VIBE_OTHELLO_WASM_SIDE_BLACK ||
         side_to_move == VIBE_OTHELLO_WASM_SIDE_WHITE;
}

constexpr Color to_engine_side(uint8_t side_to_move) noexcept {
  return side_to_move == VIBE_OTHELLO_WASM_SIDE_BLACK ? Color::black : Color::white;
}

constexpr vibe_othello_wasm_position to_wasm_position(Position position) noexcept {
  return vibe_othello_wasm_position{
      .player = position.player,
      .opponent = position.opponent,
      .side_to_move = to_wasm_side(position.side_to_move),
  };
}

uint32_t to_engine_position(const vibe_othello_wasm_position& input,
                            Position* out_position) noexcept {
  if (!is_valid_wasm_side(input.side_to_move)) {
    return VIBE_OTHELLO_WASM_STATUS_INVALID_POSITION;
  }

  const Position position{
      .player = input.player,
      .opponent = input.opponent,
      .side_to_move = to_engine_side(input.side_to_move),
  };
  if (!vibe_othello::board_core::is_valid(position)) {
    return VIBE_OTHELLO_WASM_STATUS_INVALID_POSITION;
  }

  *out_position = position;
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

constexpr vibe_othello_wasm_position_query empty_query(uint32_t status) noexcept {
  return vibe_othello_wasm_position_query{
      .status = status,
      .legal_moves = 0,
      .has_legal_move = 0,
      .is_terminal = 0,
  };
}

constexpr vibe_othello_wasm_apply_result empty_apply_result(uint32_t status) noexcept {
  return vibe_othello_wasm_apply_result{
      .status = status,
      .position = {},
      .flipped = 0,
      .legal_moves = 0,
      .has_legal_move = 0,
      .is_terminal = 0,
  };
}

constexpr vibe_othello_wasm_search_result empty_search_result(uint32_t status) noexcept {
  return vibe_othello_wasm_search_result{
      .status = status,
      .has_best_move = 0,
      .best_move_square = 64,
      .is_pass = 0,
      .reserved0 = 0,
      .score = 0,
      .completed_depth = 0,
      .nodes = 0,
      .elapsed_ms = 0,
      .stopped = 0,
      .exact = 0,
  };
}

vibe_othello_wasm_position_query query_position(Position position) noexcept {
  return vibe_othello_wasm_position_query{
      .status = VIBE_OTHELLO_WASM_STATUS_OK,
      .legal_moves = vibe_othello::board_core::legal_moves(position),
      .has_legal_move =
          vibe_othello::board_core::has_legal_move(position) ? uint8_t{1} : uint8_t{0},
      .is_terminal = vibe_othello::board_core::is_terminal(position) ? uint8_t{1} : uint8_t{0},
  };
}

vibe_othello_wasm_apply_result apply_result(Position position, Bitboard flipped) noexcept {
  const vibe_othello_wasm_position_query query = query_position(position);
  return vibe_othello_wasm_apply_result{
      .status = VIBE_OTHELLO_WASM_STATUS_OK,
      .position = to_wasm_position(position),
      .flipped = flipped,
      .legal_moves = query.legal_moves,
      .has_legal_move = query.has_legal_move,
      .is_terminal = query.is_terminal,
  };
}

uint32_t elapsed_ms_to_wasm(std::chrono::milliseconds elapsed) noexcept {
  const auto count = elapsed.count();
  if (count <= 0) {
    return 0;
  }
  const auto max = static_cast<decltype(count)>(std::numeric_limits<uint32_t>::max());
  return static_cast<uint32_t>(std::min(count, max));
}

uint32_t completed_depth_to_wasm(vibe_othello::search::Depth depth) noexcept {
  if (depth <= 0) {
    return 0;
  }
  return static_cast<uint32_t>(depth);
}

uint8_t bound_to_wasm(vibe_othello::search::BoundType bound) noexcept {
  switch (bound) {
  case vibe_othello::search::BoundType::exact:
    return VIBE_OTHELLO_WASM_BOUND_EXACT;
  case vibe_othello::search::BoundType::lower:
    return VIBE_OTHELLO_WASM_BOUND_LOWER;
  case vibe_othello::search::BoundType::upper:
    return VIBE_OTHELLO_WASM_BOUND_UPPER;
  }
  return VIBE_OTHELLO_WASM_BOUND_EXACT;
}

uint8_t score_kind_to_wasm(vibe_othello::search::ScoreKind score_kind) noexcept {
  switch (score_kind) {
  case vibe_othello::search::ScoreKind::unavailable:
    return VIBE_OTHELLO_WASM_SCORE_UNAVAILABLE;
  case vibe_othello::search::ScoreKind::heuristic:
    return VIBE_OTHELLO_WASM_SCORE_HEURISTIC;
  case vibe_othello::search::ScoreKind::exact_disc_diff:
    return VIBE_OTHELLO_WASM_SCORE_EXACT_DISC_DIFF;
  case vibe_othello::search::ScoreKind::win_loss_draw:
    return VIBE_OTHELLO_WASM_SCORE_WIN_LOSS_DRAW;
  }
  return VIBE_OTHELLO_WASM_SCORE_UNAVAILABLE;
}

bool stronger_root_move(const vibe_othello::search::RootMoveInfo& left,
                        const vibe_othello::search::RootMoveInfo& right) noexcept {
  if (left.score != right.score) {
    return left.score > right.score;
  }
  if (left.move.kind != right.move.kind) {
    return left.move.kind == MoveKind::normal;
  }
  return left.move.kind == MoveKind::normal && left.move.square.index < right.move.square.index;
}

bool fill_best_move(Move move, vibe_othello_wasm_search_result* out_result) noexcept {
  out_result->has_best_move = 1;
  if (move.kind == MoveKind::pass) {
    out_result->best_move_square = 64;
    out_result->is_pass = 1;
    return true;
  }

  if (move.kind != MoveKind::normal ||
      !vibe_othello::board_core::is_valid_square_index(move.square.index)) {
    return false;
  }

  out_result->best_move_square = move.square.index;
  out_result->is_pass = 0;
  return true;
}

uint32_t fill_search_result(const vibe_othello::search::SearchResult& result, bool probcut_enabled,
                            vibe_othello_wasm_search_result* out_result) noexcept {
  *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_OK);
  out_result->score = result.score;
  out_result->completed_depth = completed_depth_to_wasm(result.completed_depth);
  out_result->nodes = result.nodes;
  out_result->elapsed_ms = elapsed_ms_to_wasm(result.elapsed);
  out_result->stopped = result.stopped ? uint8_t{1} : uint8_t{0};
  out_result->exact = result.exact ? uint8_t{1} : uint8_t{0};
  out_result->reserved0 = static_cast<uint8_t>(
      (probcut_enabled ? VIBE_OTHELLO_WASM_SEARCH_RESULT_FLAG_PROBCUT_ENABLED : 0) |
      (score_kind_to_wasm(result.score_kind) << VIBE_OTHELLO_WASM_SEARCH_RESULT_SCORE_KIND_SHIFT) |
      (bound_to_wasm(result.bound) << VIBE_OTHELLO_WASM_SEARCH_RESULT_BOUND_SHIFT));

  if (result.best_move.has_value() && !fill_best_move(*result.best_move, out_result)) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
    return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
  }

  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t search_best_move(uintptr_t eval_handle, const vibe_othello_wasm_position* position,
                          uint32_t max_depth, uint32_t max_nodes, uint32_t max_time_ms,
                          std::optional<SearchPresetRequest> preset_request,
                          vibe_othello_wasm_search_result* out_result) noexcept {
  if (out_result == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_OK);

  if (position == nullptr) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  if (eval_handle == 0) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED);
    return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
  }

  if (max_depth == 0 && max_nodes == 0 && max_time_ms == 0) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }
  if (max_depth > static_cast<uint32_t>(std::numeric_limits<vibe_othello::search::Depth>::max())) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }

  try {
    WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
    if (artifact == nullptr) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED);
      return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
    }

    Position engine_position{};
    const uint32_t status = to_engine_position(*position, &engine_position);
    if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
      *out_result = empty_search_result(status);
      return status;
    }

    vibe_othello::search::SearchOptions options{};
    if (preset_request.has_value()) {
      options = vibe_othello::wasm_adapter::internal::search_options_for_preset(
          preset_request->preset, preset_request->exact_endgame_empties,
          runtime_identity(*artifact));
      vibe_othello::wasm_adapter::internal::apply_root_position_policy(engine_position, &options);
    }

    const vibe_othello::search::SearchLimits limits{
        .max_depth = static_cast<vibe_othello::search::Depth>(max_depth),
        .max_nodes = max_nodes,
        .max_time = std::chrono::milliseconds{max_time_ms},
        .infinite = false,
        .stop_requested = nullptr,
    };
    if (!artifact->retain_search_session) {
      artifact->search_session.clear();
    }
    const vibe_othello::search::SearchResult result = vibe_othello::search::search_iterative(
        artifact->search_session, engine_position, artifact->evaluator, limits, options);
    return fill_search_result(result, options.probcut_options.use_probcut, out_result);
  } catch (...) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
    return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
  }
}

} // namespace

extern "C" {

uint32_t vibe_othello_wasm_abi_version(void) noexcept {
  return VIBE_OTHELLO_WASM_ABI_VERSION;
}

uint32_t vibe_othello_wasm_sizeof_position(void) noexcept {
  return sizeof(vibe_othello_wasm_position);
}

uint32_t vibe_othello_wasm_offsetof_position_player(void) noexcept {
  return offsetof(vibe_othello_wasm_position, player);
}

uint32_t vibe_othello_wasm_offsetof_position_opponent(void) noexcept {
  return offsetof(vibe_othello_wasm_position, opponent);
}

uint32_t vibe_othello_wasm_offsetof_position_side_to_move(void) noexcept {
  return offsetof(vibe_othello_wasm_position, side_to_move);
}

uint32_t vibe_othello_wasm_sizeof_position_query(void) noexcept {
  return sizeof(vibe_othello_wasm_position_query);
}

uint32_t vibe_othello_wasm_offsetof_position_query_status(void) noexcept {
  return offsetof(vibe_othello_wasm_position_query, status);
}

uint32_t vibe_othello_wasm_offsetof_position_query_legal_moves(void) noexcept {
  return offsetof(vibe_othello_wasm_position_query, legal_moves);
}

uint32_t vibe_othello_wasm_offsetof_position_query_has_legal_move(void) noexcept {
  return offsetof(vibe_othello_wasm_position_query, has_legal_move);
}

uint32_t vibe_othello_wasm_offsetof_position_query_is_terminal(void) noexcept {
  return offsetof(vibe_othello_wasm_position_query, is_terminal);
}

uint32_t vibe_othello_wasm_sizeof_apply_result(void) noexcept {
  return sizeof(vibe_othello_wasm_apply_result);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_status(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, status);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_position(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, position);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_flipped(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, flipped);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_legal_moves(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, legal_moves);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_has_legal_move(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, has_legal_move);
}

uint32_t vibe_othello_wasm_offsetof_apply_result_is_terminal(void) noexcept {
  return offsetof(vibe_othello_wasm_apply_result, is_terminal);
}

uint32_t vibe_othello_wasm_sizeof_search_result(void) noexcept {
  return sizeof(vibe_othello_wasm_search_result);
}

uint32_t vibe_othello_wasm_offsetof_search_result_status(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, status);
}

uint32_t vibe_othello_wasm_offsetof_search_result_has_best_move(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, has_best_move);
}

uint32_t vibe_othello_wasm_offsetof_search_result_best_move_square(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, best_move_square);
}

uint32_t vibe_othello_wasm_offsetof_search_result_is_pass(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, is_pass);
}

uint32_t vibe_othello_wasm_offsetof_search_result_flags(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, reserved0);
}

uint32_t vibe_othello_wasm_offsetof_search_result_score(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, score);
}

uint32_t vibe_othello_wasm_offsetof_search_result_completed_depth(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, completed_depth);
}

uint32_t vibe_othello_wasm_offsetof_search_result_nodes(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, nodes);
}

uint32_t vibe_othello_wasm_offsetof_search_result_elapsed_ms(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, elapsed_ms);
}

uint32_t vibe_othello_wasm_offsetof_search_result_stopped(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, stopped);
}

uint32_t vibe_othello_wasm_offsetof_search_result_exact(void) noexcept {
  return offsetof(vibe_othello_wasm_search_result, exact);
}

uint32_t vibe_othello_wasm_sizeof_root_move(void) noexcept {
  return sizeof(vibe_othello_wasm_root_move);
}

uint32_t vibe_othello_wasm_offsetof_root_move_score(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, score);
}

uint32_t vibe_othello_wasm_offsetof_root_move_completed_depth(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, completed_depth);
}

uint32_t vibe_othello_wasm_offsetof_root_move_square(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, square);
}

uint32_t vibe_othello_wasm_offsetof_root_move_exact(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, exact);
}

uint32_t vibe_othello_wasm_offsetof_root_move_bound(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, bound);
}

uint32_t vibe_othello_wasm_offsetof_root_move_score_kind(void) noexcept {
  return offsetof(vibe_othello_wasm_root_move, score_kind);
}

uint32_t vibe_othello_wasm_initial_position(vibe_othello_wasm_position* out_position) noexcept {
  if (out_position == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  *out_position = to_wasm_position(vibe_othello::board_core::initial_position());
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_query_position(const vibe_othello_wasm_position* position,
                                          vibe_othello_wasm_position_query* out_query) noexcept {
  if (out_query == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_query = empty_query(VIBE_OTHELLO_WASM_STATUS_OK);

  if (position == nullptr) {
    *out_query = empty_query(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  Position engine_position{};
  const uint32_t status = to_engine_position(*position, &engine_position);
  if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
    *out_query = empty_query(status);
    return status;
  }

  *out_query = query_position(engine_position);
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_apply_move(const vibe_othello_wasm_position* position,
                                      uint8_t square_index,
                                      vibe_othello_wasm_apply_result* out_result) noexcept {
  if (out_result == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_OK);

  if (position == nullptr) {
    *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  Position engine_position{};
  uint32_t status = to_engine_position(*position, &engine_position);
  if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
    *out_result = empty_apply_result(status);
    return status;
  }

  if (!vibe_othello::board_core::is_valid_square_index(square_index)) {
    *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_INVALID_MOVE);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_MOVE;
  }

  MoveDelta delta{};
  const Square square = vibe_othello::board_core::square_from_index(square_index);
  if (!vibe_othello::board_core::apply_move(&engine_position,
                                            vibe_othello::board_core::make_move(square), &delta)) {
    *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_ILLEGAL_MOVE);
    return VIBE_OTHELLO_WASM_STATUS_ILLEGAL_MOVE;
  }

  *out_result = apply_result(engine_position, delta.flipped);
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_apply_pass(const vibe_othello_wasm_position* position,
                                      vibe_othello_wasm_apply_result* out_result) noexcept {
  if (out_result == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_OK);

  if (position == nullptr) {
    *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  Position engine_position{};
  const uint32_t status = to_engine_position(*position, &engine_position);
  if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
    *out_result = empty_apply_result(status);
    return status;
  }

  MoveDelta delta{};
  if (!vibe_othello::board_core::apply_pass(&engine_position, &delta)) {
    *out_result = empty_apply_result(VIBE_OTHELLO_WASM_STATUS_ILLEGAL_PASS);
    return VIBE_OTHELLO_WASM_STATUS_ILLEGAL_PASS;
  }

  *out_result = apply_result(engine_position, delta.flipped);
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_load_eval_artifact(const uint8_t* manifest_text,
                                              uint32_t manifest_text_size,
                                              const uint8_t* weights_bytes,
                                              uint32_t weights_bytes_size,
                                              uintptr_t* out_eval_handle) noexcept {
  if (out_eval_handle == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_eval_handle = 0;

  if (manifest_text_size == 0 || weights_bytes_size == 0) {
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }
  if (manifest_text == nullptr || weights_bytes == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }

  try {
    const std::string_view manifest_view{reinterpret_cast<const char*>(manifest_text),
                                         manifest_text_size};
    const std::span<const uint8_t> weights_view{weights_bytes, weights_bytes_size};
    vibe_othello::evaluation::PatternArtifactBytesLoadResult load_result =
        vibe_othello::evaluation::load_pattern_artifact_from_bytes(manifest_view, weights_view,
                                                                   "<wasm-memory>");
    if (!load_result.ok()) {
      return VIBE_OTHELLO_WASM_STATUS_ARTIFACT_LOAD_FAILED;
    }

    auto artifact = std::make_unique<WasmEvaluationArtifact>(std::move(*load_result.artifact));
    const uintptr_t handle = allocate_artifact_handle(std::move(artifact));
    if (handle == 0) {
      return VIBE_OTHELLO_WASM_STATUS_ARTIFACT_LOAD_FAILED;
    }

    *out_eval_handle = handle;
    return VIBE_OTHELLO_WASM_STATUS_OK;
  } catch (...) {
    return VIBE_OTHELLO_WASM_STATUS_ARTIFACT_LOAD_FAILED;
  }
}

void vibe_othello_wasm_free_eval_artifact(uintptr_t eval_handle) noexcept {
  if (eval_handle == 0) {
    return;
  }

  try {
    artifact_registry().erase(eval_handle);
  } catch (...) {
  }
}

uint32_t vibe_othello_wasm_set_search_session_reuse(uintptr_t eval_handle,
                                                    uint8_t retain) noexcept {
  if (retain > 1) {
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }
  WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
  if (artifact == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
  }
  artifact->search_session.clear();
  artifact->retain_search_session = retain != 0;
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_reset_search_session(uintptr_t eval_handle) noexcept {
  WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
  if (artifact == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
  }
  artifact->search_session.clear();
  return VIBE_OTHELLO_WASM_STATUS_OK;
}

uint32_t vibe_othello_wasm_evaluate_position(uintptr_t eval_handle,
                                             const vibe_othello_wasm_position* position,
                                             int32_t* out_score) noexcept {
  if (position == nullptr || out_score == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_score = 0;

  try {
    WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
    if (artifact == nullptr) {
      return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
    }

    Position engine_position{};
    const uint32_t status = to_engine_position(*position, &engine_position);
    if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
      return status;
    }

    *out_score = artifact->evaluator.evaluate(engine_position);
    return VIBE_OTHELLO_WASM_STATUS_OK;
  } catch (...) {
    return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
  }
}

uint32_t vibe_othello_wasm_search_best_move(uintptr_t eval_handle,
                                            const vibe_othello_wasm_position* position,
                                            uint32_t max_depth, uint32_t max_nodes,
                                            uint32_t max_time_ms,
                                            vibe_othello_wasm_search_result* out_result) noexcept {
  return search_best_move(eval_handle, position, max_depth, max_nodes, max_time_ms, std::nullopt,
                          out_result);
}

uint32_t vibe_othello_wasm_search_best_move_v2(
    uintptr_t eval_handle, const vibe_othello_wasm_position* position, uint32_t max_depth,
    uint32_t max_nodes, uint32_t max_time_ms, uint32_t search_preset,
    uint32_t exact_endgame_empties, vibe_othello_wasm_search_result* out_result) noexcept {
  if (out_result == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  if (!vibe_othello::wasm_adapter::internal::is_valid_search_preset(search_preset) ||
      exact_endgame_empties > vibe_othello::board_core::kSquareCount) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }
  if (exact_endgame_empties != 0 && max_nodes == 0 && max_time_ms == 0) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }

  return search_best_move(
      eval_handle, position, max_depth, max_nodes, max_time_ms,
      SearchPresetRequest{
          .preset = search_preset,
          .exact_endgame_empties = static_cast<std::uint8_t>(exact_endgame_empties),
      },
      out_result);
}

uint32_t vibe_othello_wasm_choose_opponent_move_v2(
    uintptr_t eval_handle, const vibe_othello_wasm_position* position, uint32_t max_depth,
    uint32_t max_nodes, uint32_t max_time_ms, uint32_t search_preset,
    uint32_t exact_endgame_empties, uint32_t best_move_probability_permille,
    uint32_t candidate_rank_limit, uint32_t candidate_percent_permille, uint32_t corner_preference,
    uint32_t corner_preference_permille, uint32_t flip_count_preference_permille,
    uint32_t random_seed_low, uint32_t random_seed_high, uint32_t ply,
    vibe_othello_wasm_search_result* out_result, uint32_t* out_selected_rank,
    uint32_t* out_candidate_count) noexcept {
  if (out_result == nullptr || out_selected_rank == nullptr || out_candidate_count == nullptr) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_OK);
  *out_selected_rank = 0;
  *out_candidate_count = 0;
  if (position == nullptr) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  if (!vibe_othello::wasm_adapter::internal::is_valid_search_preset(search_preset) ||
      exact_endgame_empties > 60 || best_move_probability_permille > 1000 ||
      candidate_rank_limit > vibe_othello::board_core::kSquareCount ||
      candidate_percent_permille == 0 || candidate_percent_permille > 1000 ||
      corner_preference > VIBE_OTHELLO_WASM_CORNER_PREFERENCE_PROBABILISTIC ||
      corner_preference_permille > 1000 || flip_count_preference_permille > 1000 ||
      max_depth == 0 ||
      max_depth > static_cast<uint32_t>(std::numeric_limits<vibe_othello::search::Depth>::max())) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }

  try {
    WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
    if (artifact == nullptr) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED);
      return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
    }
    Position engine_position{};
    const uint32_t position_status = to_engine_position(*position, &engine_position);
    if (position_status != VIBE_OTHELLO_WASM_STATUS_OK) {
      *out_result = empty_search_result(position_status);
      return position_status;
    }

    const vibe_othello::opponent::Config config{
        .search =
            vibe_othello::opponent::SearchConfig{
                .limits =
                    vibe_othello::search::SearchLimits{
                        .max_depth = static_cast<vibe_othello::search::Depth>(max_depth),
                        .max_nodes = max_nodes,
                        .max_time = std::chrono::milliseconds{max_time_ms},
                    },
                .preset = opponent_preset(search_preset),
                .exact_endgame_empties = static_cast<std::uint8_t>(exact_endgame_empties),
            },
        .selection =
            vibe_othello::opponent::SelectionConfig{
                .best_move_probability_permille =
                    static_cast<std::uint16_t>(best_move_probability_permille),
                .candidate_rank_limit = static_cast<std::uint8_t>(candidate_rank_limit),
                .candidate_percent_permille =
                    static_cast<std::uint16_t>(candidate_percent_permille),
                .corner_preference =
                    static_cast<vibe_othello::opponent::CornerPreference>(corner_preference),
                .corner_preference_permille =
                    static_cast<std::uint16_t>(corner_preference_permille),
                .flip_count_preference_permille =
                    static_cast<std::uint16_t>(flip_count_preference_permille),
            },
    };
    if (!vibe_othello::opponent::is_valid(config)) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
      return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
    }

    if (!artifact->retain_search_session) {
      artifact->search_session.clear();
    }
    const std::uint64_t game_seed =
        (static_cast<std::uint64_t>(random_seed_high) << 32U) | random_seed_low;
    const std::uint64_t random_key =
        game_seed ^ (UINT64_C(0x9e3779b97f4a7c15) * (static_cast<std::uint64_t>(ply) + 1));
    const vibe_othello::opponent::MoveResult result = vibe_othello::opponent::choose_move(
        artifact->search_session, engine_position, artifact->evaluator, config, random_key,
        runtime_identity(*artifact));
    if (result.status == vibe_othello::opponent::MoveStatus::invalid_config) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
      return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
    }
    if (result.status != vibe_othello::opponent::MoveStatus::ok || !result.move.has_value()) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
      return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
    }
    const uint32_t status = fill_search_result(result.search, result.probcut_enabled, out_result);
    if (status != VIBE_OTHELLO_WASM_STATUS_OK) {
      return status;
    }
    *out_selected_rank = result.selected_rank;
    *out_candidate_count = result.candidate_count;
    return VIBE_OTHELLO_WASM_STATUS_OK;
  } catch (...) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
    return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
  }
}

uint32_t vibe_othello_wasm_analyze_root_moves_v1(
    uintptr_t eval_handle, const vibe_othello_wasm_position* position, uint32_t max_depth,
    uint32_t max_nodes, uint32_t max_time_ms, uint32_t search_preset,
    uint32_t exact_endgame_empties, vibe_othello_wasm_search_result* out_result,
    vibe_othello_wasm_root_move* out_candidates, uint32_t candidate_capacity,
    uint32_t* out_candidate_count) noexcept {
  if (out_result == nullptr || out_candidate_count == nullptr ||
      (candidate_capacity != 0 && out_candidates == nullptr)) {
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_OK);
  *out_candidate_count = 0;
  if (position == nullptr) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_NULL_POINTER);
    return VIBE_OTHELLO_WASM_STATUS_NULL_POINTER;
  }
  if (!vibe_othello::wasm_adapter::internal::is_valid_search_preset(search_preset) ||
      exact_endgame_empties > 60 || candidate_capacity == 0 ||
      candidate_capacity > vibe_othello::board_core::kSquareCount || max_depth == 0 ||
      max_depth > static_cast<uint32_t>(std::numeric_limits<vibe_othello::search::Depth>::max()) ||
      (exact_endgame_empties != 0 && max_nodes == 0 && max_time_ms == 0)) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
    return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
  }

  try {
    WasmEvaluationArtifact* artifact = find_artifact(eval_handle);
    if (artifact == nullptr) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED);
      return VIBE_OTHELLO_WASM_STATUS_EVALUATOR_NOT_LOADED;
    }

    Position engine_position{};
    const uint32_t position_status = to_engine_position(*position, &engine_position);
    if (position_status != VIBE_OTHELLO_WASM_STATUS_OK) {
      *out_result = empty_search_result(position_status);
      return position_status;
    }
    if (!vibe_othello::board_core::has_legal_move(engine_position)) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT);
      return VIBE_OTHELLO_WASM_STATUS_INVALID_ARGUMENT;
    }

    const vibe_othello::opponent::Config config{
        .search =
            vibe_othello::opponent::SearchConfig{
                .limits =
                    vibe_othello::search::SearchLimits{
                        .max_depth = static_cast<vibe_othello::search::Depth>(max_depth),
                        .max_nodes = max_nodes,
                        .max_time = std::chrono::milliseconds{max_time_ms},
                    },
                .preset = opponent_preset(search_preset),
                .exact_endgame_empties = static_cast<std::uint8_t>(exact_endgame_empties),
            },
        .selection =
            vibe_othello::opponent::SelectionConfig{
                .best_move_probability_permille = 1000,
                .candidate_rank_limit = 1,
                .candidate_percent_permille = 1000,
            },
    };

    vibe_othello::search::SearchSession analysis_session{wasm_search_session_config()};
    vibe_othello::opponent::MoveResult result =
        vibe_othello::opponent::choose_move(analysis_session, engine_position, artifact->evaluator,
                                            config, 0, runtime_identity(*artifact));
    if (result.status != vibe_othello::opponent::MoveStatus::ok || !result.complete_candidate_set ||
        !result.move.has_value()) {
      *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
      return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
    }

    std::vector<vibe_othello::search::RootMoveInfo> candidates = result.search.root_moves;
    std::sort(candidates.begin(), candidates.end(), stronger_root_move);
    const std::size_t written_count = std::min<std::size_t>(candidate_capacity, candidates.size());
    for (std::size_t index = 0; index < written_count; ++index) {
      const vibe_othello::search::RootMoveInfo& candidate = candidates[index];
      if (candidate.move.kind != MoveKind::normal ||
          !vibe_othello::board_core::is_valid_square_index(candidate.move.square.index)) {
        *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
        *out_candidate_count = 0;
        return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
      }
      out_candidates[index] = vibe_othello_wasm_root_move{
          .score = candidate.score,
          .completed_depth = completed_depth_to_wasm(candidate.depth),
          .square = candidate.move.square.index,
          .exact = candidate.exact ? uint8_t{1} : uint8_t{0},
          .bound = bound_to_wasm(candidate.bound),
          .score_kind = score_kind_to_wasm(candidate.score_kind),
      };
    }

    const uint32_t result_status =
        fill_search_result(result.search, result.probcut_enabled, out_result);
    if (result_status != VIBE_OTHELLO_WASM_STATUS_OK) {
      return result_status;
    }
    *out_candidate_count = static_cast<uint32_t>(written_count);
    return VIBE_OTHELLO_WASM_STATUS_OK;
  } catch (...) {
    *out_result = empty_search_result(VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED);
    *out_candidate_count = 0;
    return VIBE_OTHELLO_WASM_STATUS_SEARCH_FAILED;
  }
}

uint32_t vibe_othello_wasm_choose_opponent_move_v1(
    uintptr_t eval_handle, const vibe_othello_wasm_position* position, uint32_t max_depth,
    uint32_t max_nodes, uint32_t max_time_ms, uint32_t search_preset,
    uint32_t exact_endgame_empties, uint32_t best_move_probability_permille,
    uint32_t candidate_rank_limit, uint32_t candidate_percent_permille, uint32_t random_seed_low,
    uint32_t random_seed_high, uint32_t ply, vibe_othello_wasm_search_result* out_result,
    uint32_t* out_selected_rank, uint32_t* out_candidate_count) noexcept {
  return vibe_othello_wasm_choose_opponent_move_v2(
      eval_handle, position, max_depth, max_nodes, max_time_ms, search_preset,
      exact_endgame_empties, best_move_probability_permille, candidate_rank_limit,
      candidate_percent_permille, VIBE_OTHELLO_WASM_CORNER_PREFERENCE_SEARCHED_BEST, 0, 0,
      random_seed_low, random_seed_high, ply, out_result, out_selected_rank, out_candidate_count);
}

} // extern "C"
