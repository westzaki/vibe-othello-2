#include "vibe_othello/evaluation/pattern_evaluator.h"

#include "vibe_othello/evaluation/pattern.h"

#include <algorithm>
#include <array>
#include <bit>
#include <cassert>
#include <cstdint>
#include <limits>
#include <optional>
#include <span>
#include <stdexcept>
#include <utility>

namespace vibe_othello::evaluation {
namespace {

[[nodiscard]] std::optional<std::size_t>
expected_table_weight_count(std::uint8_t phase_count, std::uint8_t pattern_length) noexcept {
  if (pattern_length == 0) {
    return std::nullopt;
  }
  const std::optional<std::uint32_t> pattern_count = checked_pattern_size(pattern_length);
  if (!pattern_count.has_value()) {
    return std::nullopt;
  }
  if (phase_count == 0) {
    return std::nullopt;
  }
  return static_cast<std::size_t>(*pattern_count) * phase_count;
}

std::uint32_t color_swapped_pattern_index(std::uint32_t index) noexcept {
  std::uint32_t swapped = 0;
  std::uint32_t power = 1;
  while (index != 0) {
    const std::uint32_t digit = index % 3;
    swapped += (digit == 1 ? 2 : digit == 2 ? 1 : 0) * power;
    index /= 3;
    power *= 3;
  }
  return swapped;
}

[[nodiscard]] std::int64_t max_abs_weight(std::span<const search::Score> weights) noexcept {
  std::int64_t max_weight = 0;
  for (search::Score weight : weights) {
    const std::int64_t abs_weight =
        weight < 0 ? -static_cast<std::int64_t>(weight) : static_cast<std::int64_t>(weight);
    if (abs_weight > max_weight) {
      max_weight = abs_weight;
    }
  }
  return max_weight;
}

void validate_instance_squares(const PatternFeatureTable& feature_table) {
  for (const std::vector<board_core::Square>& squares : feature_table.instances) {
    if (squares.size() != feature_table.pattern_length) {
      throw std::invalid_argument("pattern feature instance length does not match schema");
    }

    std::array<bool, board_core::kSquareCount> seen{};
    for (const board_core::Square square : squares) {
      if (!board_core::is_valid(square)) {
        throw std::invalid_argument("pattern feature instance uses an invalid square");
      }
      if (seen[square.index]) {
        throw std::invalid_argument("pattern feature instance uses a duplicate square");
      }
      seen[square.index] = true;
    }
  }
}

void validate_score_range(const PatternWeights& weights, const PatternFeatureSet& feature_set) {
  if (weights.score_scale() == 0) {
    throw std::invalid_argument("pattern evaluator score scale must be positive");
  }
  const std::int64_t scaled_score_limit =
      static_cast<std::int64_t>(search::kScoreWin - 1) * weights.score_scale();
  std::int64_t max_score = max_abs_weight(weights.phase_biases());
  if (max_score > scaled_score_limit) {
    throw std::invalid_argument("pattern evaluator weights can produce search sentinel scores");
  }
  for (std::size_t table_index = 0; table_index < feature_set.tables.size(); ++table_index) {
    const std::int64_t table_max_weight = max_abs_weight(weights.tables()[table_index].weights);
    if (table_max_weight == 0 || feature_set.tables[table_index].instances.empty()) {
      continue;
    }

    const std::size_t max_safe_instances =
        static_cast<std::size_t>(scaled_score_limit / table_max_weight);
    if (feature_set.tables[table_index].instances.size() > max_safe_instances) {
      throw std::invalid_argument("pattern evaluator weights can produce search sentinel scores");
    }

    const std::int64_t contribution =
        table_max_weight *
        static_cast<std::int64_t>(feature_set.tables[table_index].instances.size());
    if (max_score > scaled_score_limit - contribution) {
      throw std::invalid_argument("pattern evaluator weights can produce search sentinel scores");
    }
    max_score += contribution;
  }
}

void validate_pattern_evaluator_inputs(const PatternWeights& weights,
                                       const PatternFeatureSet& feature_set) {
  if (weights.tables().size() != feature_set.tables.size()) {
    throw std::invalid_argument("pattern evaluator table count does not match weights");
  }
  if (weights.phase_biases().size() != weights.phase_count()) {
    throw std::invalid_argument("pattern evaluator bias count does not match phase count");
  }

  for (std::uint8_t disc_count = 0; disc_count < PatternWeights::kDiscCountEntries; ++disc_count) {
    if (weights.phase_for_disc_count(disc_count) >= weights.phase_count()) {
      throw std::invalid_argument("pattern evaluator weights use an invalid phase mapping");
    }
  }

  for (std::size_t table_index = 0; table_index < feature_set.tables.size(); ++table_index) {
    const PatternFeatureTable& feature_table = feature_set.tables[table_index];
    const PatternWeightTable& weight_table = weights.tables()[table_index];

    if (feature_table.pattern_id != weight_table.pattern_id) {
      throw std::invalid_argument("pattern evaluator table id does not match weights");
    }
    if (feature_table.pattern_length != weight_table.pattern_length) {
      throw std::invalid_argument("pattern evaluator table length does not match weights");
    }

    const std::optional<std::size_t> expected_weight_count =
        expected_table_weight_count(weights.phase_count(), weight_table.pattern_length);
    if (!expected_weight_count.has_value() ||
        weight_table.weights.size() != *expected_weight_count) {
      throw std::invalid_argument("pattern evaluator table weight count does not match schema");
    }

    validate_instance_squares(feature_table);
  }

  validate_score_range(weights, feature_set);
}

} // namespace

PatternEvaluator::PatternEvaluator(PatternWeights weights, PatternFeatureSet feature_set)
    : feature_set_(std::move(feature_set)) {
  validate_pattern_evaluator_inputs(weights, feature_set_);

  const std::uint8_t phase_count = weights.phase_count();
  score_scale_ = weights.score_scale();
  phase_biases_.assign(weights.phase_biases().begin(), weights.phase_biases().end());
  for (std::uint8_t discs = 0; discs < phase_by_disc_count_.size(); ++discs) {
    phase_by_disc_count_[discs] = weights.phase_for_disc_count(discs);
  }

  const std::span<const PatternWeightTable> weight_tables = weights.tables();
  std::size_t total_weight_count = 0;
  for (const PatternWeightTable& table : weight_tables) {
    total_weight_count += table.weights.size();
  }
  if (total_weight_count > std::numeric_limits<std::uint32_t>::max()) {
    throw std::invalid_argument("pattern evaluator weights exceed addressable offset range");
  }
  flat_weights_.reserve(total_weight_count);
  table_phase_offsets_.resize(static_cast<std::size_t>(phase_count) * weight_tables.size());
  for (std::size_t table_index = 0; table_index < weight_tables.size(); ++table_index) {
    const PatternWeightTable& table = weight_tables[table_index];
    const std::size_t table_start = flat_weights_.size();
    const std::uint32_t table_size = pattern_size(table.pattern_length);
    flat_weights_.insert(flat_weights_.end(), table.weights.begin(), table.weights.end());
    for (std::uint8_t phase = 0; phase < phase_count; ++phase) {
      table_phase_offsets_[static_cast<std::size_t>(phase) * weight_tables.size() + table_index] =
          static_cast<std::uint32_t>(table_start + static_cast<std::size_t>(phase) * table_size);
    }
  }
  const bool weights_fit_int16 =
      std::all_of(flat_weights_.begin(), flat_weights_.end(), [](search::Score weight) {
        return weight >= std::numeric_limits<std::int16_t>::min() &&
               weight <= std::numeric_limits<std::int16_t>::max();
      });
  if (weights_fit_int16) {
    compact_flat_weights_.assign(flat_weights_.begin(), flat_weights_.end());
    flat_weights_.clear();
    flat_weights_.shrink_to_fit();
  }

  std::array<std::vector<SquareContribution>, board_core::kSquareCount> contributions_by_square;
  for (std::size_t table_index = 0; table_index < feature_set_.tables.size(); ++table_index) {
    const PatternFeatureTable& table = feature_set_.tables[table_index];
    for (const std::vector<board_core::Square>& squares : table.instances) {
      const std::uint32_t instance_id = static_cast<std::uint32_t>(instances_.size());
      instances_.push_back(InstanceDescriptor{
          .square_offset = flat_squares_.size(),
          .table_index = table_index,
          .pattern_size = pattern_size(table.pattern_length),
          .pattern_length = table.pattern_length,
      });

      std::uint32_t power = 1;
      for (const board_core::Square square : squares) {
        flat_squares_.push_back(square);
        flat_powers_of_three_.push_back(power);
        contributions_by_square[square.index].push_back(SquareContribution{
            .instance_id = instance_id,
            .power_of_three = power,
        });
        power *= 3;
      }
    }
  }

  instance_phase_offsets_.resize(static_cast<std::size_t>(phase_count) * instances_.size());
  active_instance_counts_.resize(phase_count);
  std::vector<bool> active_tables(static_cast<std::size_t>(phase_count) * weight_tables.size());
  for (std::uint8_t phase = 0; phase < phase_count; ++phase) {
    for (std::size_t table_index = 0; table_index < weight_tables.size(); ++table_index) {
      const PatternWeightTable& table = weight_tables[table_index];
      const std::uint32_t table_size = pattern_size(table.pattern_length);
      const auto phase_begin =
          table.weights.begin() + static_cast<std::ptrdiff_t>(phase) * table_size;
      active_tables[static_cast<std::size_t>(phase) * weight_tables.size() + table_index] =
          std::any_of(phase_begin, phase_begin + table_size,
                      [](search::Score weight) { return weight != 0; });
    }
  }
  for (std::uint8_t phase = 0; phase < phase_count; ++phase) {
    for (std::size_t instance_id = 0; instance_id < instances_.size(); ++instance_id) {
      instance_phase_offsets_[static_cast<std::size_t>(phase) * instances_.size() + instance_id] =
          table_phase_offsets_[static_cast<std::size_t>(phase) * weight_tables.size() +
                               instances_[instance_id].table_index];
      if (active_tables[static_cast<std::size_t>(phase) * weight_tables.size() +
                        instances_[instance_id].table_index]) {
        active_instance_counts_[phase] = static_cast<std::uint32_t>(instance_id + 1);
      }
    }
  }

  for (std::size_t square = 0; square < contributions_by_square.size(); ++square) {
    if (square_contributions_.size() > std::numeric_limits<std::uint32_t>::max() ||
        contributions_by_square[square].size() > std::numeric_limits<std::uint32_t>::max()) {
      throw std::invalid_argument("pattern evaluator contributions exceed addressable range");
    }
    square_ranges_[square] = SquareContributionRange{
        .offset = static_cast<std::uint32_t>(square_contributions_.size()),
        .count = static_cast<std::uint32_t>(contributions_by_square[square].size()),
    };
    square_contributions_.insert(square_contributions_.end(),
                                 contributions_by_square[square].begin(),
                                 contributions_by_square[square].end());
  }

  std::uint32_t maximum_pattern_size = 0;
  for (const InstanceDescriptor& instance : instances_) {
    maximum_pattern_size = std::max(maximum_pattern_size, instance.pattern_size);
  }
  if (maximum_pattern_size <=
      static_cast<std::uint32_t>(std::numeric_limits<std::uint16_t>::max()) + 1U) {
    compact_color_swapped_indices_.resize(maximum_pattern_size);
    for (std::uint32_t index = 0; index < maximum_pattern_size; ++index) {
      compact_color_swapped_indices_[index] =
          static_cast<std::uint16_t>(color_swapped_pattern_index(index));
    }
  } else {
    color_swapped_indices_.resize(maximum_pattern_size);
    for (std::uint32_t index = 0; index < maximum_pattern_size; ++index) {
      color_swapped_indices_[index] = color_swapped_pattern_index(index);
    }
  }
}

search::Score PatternEvaluator::finish_score(std::int64_t scaled_score) const noexcept {
  const std::int64_t scale = score_scale_;
  const std::int64_t rounded =
      scaled_score >= 0 ? (scaled_score + scale / 2) / scale : (scaled_score - scale / 2) / scale;
  return static_cast<search::Score>(
      std::clamp(rounded, -static_cast<std::int64_t>(board_core::kSquareCount),
                 static_cast<std::int64_t>(board_core::kSquareCount)));
}

search::Score PatternEvaluator::flat_weight(std::size_t offset) const noexcept {
  if (!compact_flat_weights_.empty()) {
    return compact_flat_weights_[offset];
  }
  return flat_weights_[offset];
}

std::size_t PatternEvaluator::active_instance_count(std::uint8_t occupied_count) const noexcept {
  return active_instance_counts_[phase_by_disc_count_[occupied_count]];
}

bool PatternEvaluator::has_later_active_instance_change(
    std::uint8_t occupied_count) const noexcept {
  std::size_t previous_count = active_instance_count(occupied_count);
  for (std::size_t discs = static_cast<std::size_t>(occupied_count) + 1;
       discs < phase_by_disc_count_.size(); ++discs) {
    const std::size_t current_count = active_instance_counts_[phase_by_disc_count_[discs]];
    if (current_count != previous_count) {
      return true;
    }
    previous_count = current_count;
  }
  return false;
}

search::Score PatternEvaluator::evaluate(const board_core::Position& position) const noexcept {
  const std::uint8_t discs =
      static_cast<std::uint8_t>(std::popcount(board_core::occupied(position)));
  const std::uint8_t phase = phase_by_disc_count_[discs];
  const std::uint32_t* phase_offsets =
      instance_phase_offsets_.data() + static_cast<std::size_t>(phase) * instances_.size();

  std::int64_t scaled_score = phase_biases_[phase];
  const std::size_t active_instances = active_instance_counts_[phase];
  for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
    const InstanceDescriptor& instance = instances_[instance_id];
    std::uint32_t pattern_index = 0;
    for (std::uint8_t cell = 0; cell < instance.pattern_length; ++cell) {
      const std::size_t offset = instance.square_offset + cell;
      const board_core::Bitboard mask = board_core::bit(flat_squares_[offset]);
      if ((position.player & mask) != 0) {
        pattern_index += flat_powers_of_three_[offset];
      } else if ((position.opponent & mask) != 0) {
        pattern_index += 2 * flat_powers_of_three_[offset];
      }
    }
    scaled_score += flat_weight(phase_offsets[instance_id] + pattern_index);
  }
  return finish_score(scaled_score);
}

search::Score
PatternEvaluator::evaluate_reference(const board_core::Position& position) const noexcept {
  const std::uint8_t discs =
      static_cast<std::uint8_t>(std::popcount(board_core::occupied(position)));
  const std::uint8_t phase = phase_by_disc_count_[discs];
  std::int64_t scaled_score = phase_biases_[phase];
  const std::size_t active_instances = active_instance_counts_[phase];
  std::size_t instance_id = 0;
  for (std::size_t table_index = 0;
       table_index < feature_set_.tables.size() && instance_id < active_instances; ++table_index) {
    const std::size_t base =
        table_phase_offsets_[static_cast<std::size_t>(phase) * feature_set_.tables.size() +
                             table_index];
    for (const std::vector<board_core::Square>& squares :
         feature_set_.tables[table_index].instances) {
      scaled_score += flat_weight(base + ternary_pattern_index(position, squares));
      ++instance_id;
    }
  }
  return finish_score(scaled_score);
}

PatternEvaluator::IncrementalState
PatternEvaluator::make_incremental_state(const board_core::Position& position) const {
  return IncrementalState{this, position};
}

search::Score
PatternEvaluator::evaluate_indices(std::uint8_t occupied_count, board_core::Color side_to_move,
                                   const std::uint32_t* black_indices) const noexcept {
  const std::uint8_t phase = phase_by_disc_count_[occupied_count];
  const std::uint32_t* phase_offsets =
      instance_phase_offsets_.data() + static_cast<std::size_t>(phase) * instances_.size();
  const bool black_to_move = side_to_move == board_core::Color::black;

  std::int64_t scaled_score = phase_biases_[phase];
  const std::size_t active_instances = active_instance_counts_[phase];
  if (!compact_flat_weights_.empty()) {
    if (black_to_move) {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t index = black_indices[instance_id];
        assert(index < instances_[instance_id].pattern_size);
        scaled_score += compact_flat_weights_[phase_offsets[instance_id] + index];
      }
    } else if (!compact_color_swapped_indices_.empty()) {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t black_index = black_indices[instance_id];
        assert(black_index < instances_[instance_id].pattern_size);
        scaled_score += compact_flat_weights_[phase_offsets[instance_id] +
                                              compact_color_swapped_indices_[black_index]];
      }
    } else {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t black_index = black_indices[instance_id];
        assert(black_index < instances_[instance_id].pattern_size);
        scaled_score +=
            compact_flat_weights_[phase_offsets[instance_id] + color_swapped_indices_[black_index]];
      }
    }
  } else {
    if (black_to_move) {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t index = black_indices[instance_id];
        assert(index < instances_[instance_id].pattern_size);
        scaled_score += flat_weights_[phase_offsets[instance_id] + index];
      }
    } else if (!compact_color_swapped_indices_.empty()) {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t black_index = black_indices[instance_id];
        assert(black_index < instances_[instance_id].pattern_size);
        scaled_score +=
            flat_weights_[phase_offsets[instance_id] + compact_color_swapped_indices_[black_index]];
      }
    } else {
      for (std::size_t instance_id = 0; instance_id < active_instances; ++instance_id) {
        const std::uint32_t black_index = black_indices[instance_id];
        assert(black_index < instances_[instance_id].pattern_size);
        scaled_score +=
            flat_weights_[phase_offsets[instance_id] + color_swapped_indices_[black_index]];
      }
    }
  }
  return finish_score(scaled_score);
}

PatternEvaluator::IncrementalState::IncrementalState(const PatternEvaluator* evaluator,
                                                     board_core::Position position)
    : evaluator_(evaluator), black_indices_(evaluator->instances_.size()),
      occupied_count_(static_cast<std::uint8_t>(std::popcount(board_core::occupied(position)))),
      side_to_move_(position.side_to_move), black_discs_(board_core::black_discs(position)),
      white_discs_(board_core::white_discs(position)),
      maintain_absolute_discs_(evaluator->has_later_active_instance_change(occupied_count_)) {
  rebuild_indices(0, evaluator_->active_instance_count(occupied_count_));
}

void PatternEvaluator::IncrementalState::rebuild_indices(std::size_t begin,
                                                         std::size_t end) noexcept {
  assert(begin <= end);
  assert(end <= evaluator_->instances_.size());
  for (std::size_t instance_id = begin; instance_id < end; ++instance_id) {
    const InstanceDescriptor& instance = evaluator_->instances_[instance_id];
    std::uint32_t black_index = 0;
    for (std::uint8_t cell = 0; cell < instance.pattern_length; ++cell) {
      const std::size_t offset = instance.square_offset + cell;
      const board_core::Bitboard mask = board_core::bit(evaluator_->flat_squares_[offset]);
      const std::uint32_t power = evaluator_->flat_powers_of_three_[offset];
      if ((black_discs_ & mask) != 0) {
        black_index += power;
      } else if ((white_discs_ & mask) != 0) {
        black_index += 2 * power;
      }
    }
    black_indices_[instance_id] = black_index;
  }
}

void PatternEvaluator::IncrementalState::update_absolute_discs(board_core::MoveDelta delta,
                                                               board_core::Color mover,
                                                               int direction) noexcept {
  if (!maintain_absolute_discs_) {
    return;
  }
  const board_core::Bitboard move = board_core::bit(delta.move.square);
  const board_core::Bitboard changed = move | delta.flipped;
  if (direction > 0) {
    if (mover == board_core::Color::black) {
      black_discs_ |= changed;
      white_discs_ &= ~changed;
    } else {
      white_discs_ |= changed;
      black_discs_ &= ~changed;
    }
  } else if (mover == board_core::Color::black) {
    black_discs_ &= ~changed;
    white_discs_ |= delta.flipped;
  } else {
    white_discs_ &= ~changed;
    black_discs_ |= delta.flipped;
  }
}

search::Score PatternEvaluator::IncrementalState::evaluate() const noexcept {
  return evaluator_->evaluate_indices(occupied_count_, side_to_move_, black_indices_.data());
}

void PatternEvaluator::IncrementalState::update_normal_move(board_core::MoveDelta delta,
                                                            board_core::Color mover,
                                                            int direction) noexcept {
  const auto next_occupied_count =
      static_cast<std::uint8_t>(static_cast<int>(occupied_count_) + direction);
  const std::size_t current_active_instances = evaluator_->active_instance_count(occupied_count_);
  const std::size_t next_active_instances = evaluator_->active_instance_count(next_occupied_count);
  if (next_active_instances > current_active_instances) {
    update_absolute_discs(delta, mover, direction);
    rebuild_indices(0, next_active_instances);
    return;
  }

  const auto record_square = [&](board_core::Square square, int black_digit_delta) {
    const SquareContributionRange range = evaluator_->square_ranges_[square.index];
    const SquareContribution* contributions =
        evaluator_->square_contributions_.data() + range.offset;
    for (std::size_t offset = 0; offset < range.count; ++offset) {
      const SquareContribution contribution = contributions[offset];
      const std::size_t instance_id = contribution.instance_id;
      if (instance_id >= next_active_instances) {
        continue;
      }
      const std::int64_t black_index =
          static_cast<std::int64_t>(black_indices_[instance_id]) +
          direction * black_digit_delta * static_cast<std::int32_t>(contribution.power_of_three);
      assert(black_index >= 0);
      assert(black_index < evaluator_->instances_[instance_id].pattern_size);
      black_indices_[instance_id] = static_cast<std::uint32_t>(black_index);
    }
  };

  if (mover == board_core::Color::black) {
    record_square(delta.move.square, 1);
  } else {
    record_square(delta.move.square, 2);
  }

  board_core::Bitboard flipped = delta.flipped;
  while (flipped != 0) {
    const auto square_index = static_cast<std::uint8_t>(std::countr_zero(flipped));
    record_square(board_core::Square{square_index}, mover == board_core::Color::black ? -1 : 1);
    flipped &= flipped - 1;
  }

  update_absolute_discs(delta, mover, direction);
}

void PatternEvaluator::IncrementalState::apply_move(board_core::MoveDelta delta) noexcept {
  if (delta.move.kind == board_core::MoveKind::pass) {
    side_to_move_ = board_core::opposite(side_to_move_);
    return;
  }
  update_normal_move(delta, side_to_move_, 1);
  ++occupied_count_;
  side_to_move_ = board_core::opposite(side_to_move_);
}

void PatternEvaluator::IncrementalState::undo_move(board_core::MoveDelta delta) noexcept {
  side_to_move_ = board_core::opposite(side_to_move_);
  if (delta.move.kind == board_core::MoveKind::pass) {
    return;
  }
  update_normal_move(delta, side_to_move_, -1);
  --occupied_count_;
}

} // namespace vibe_othello::evaluation
