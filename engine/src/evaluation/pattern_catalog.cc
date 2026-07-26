#include "vibe_othello/evaluation/pattern.h"
#include "vibe_othello/evaluation/pattern_feature_set.h"

#include <cassert>
#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

namespace vibe_othello::evaluation {
namespace {

using board_core::square_from_file_rank;

struct CatalogPattern {
  std::string id;
  std::vector<std::vector<board_core::Square>> instances;
  PatternSymmetryPolicy symmetry_policy = PatternSymmetryPolicy::none;
  bool allow_duplicate_squares = false;
};

struct PatternCatalog {
  std::string id;
  std::vector<CatalogPattern> patterns;
};

[[nodiscard]] std::vector<board_core::Square> line(int file, int rank, int file_delta,
                                                   int rank_delta, std::uint8_t length) {
  std::vector<board_core::Square> result;
  result.reserve(length);
  for (std::uint8_t index = 0; index < length; ++index) {
    result.push_back(square_from_file_rank(file + file_delta * index, rank + rank_delta * index));
  }
  return result;
}

[[nodiscard]] std::vector<board_core::Square>
band(int file, int rank, int primary_file_delta, int primary_rank_delta, int secondary_file_delta,
     int secondary_rank_delta, std::uint8_t primary_length, std::uint8_t secondary_length) {
  std::vector<board_core::Square> result;
  result.reserve(static_cast<std::size_t>(primary_length) * secondary_length);
  for (std::uint8_t secondary = 0; secondary < secondary_length; ++secondary) {
    for (std::uint8_t primary = 0; primary < primary_length; ++primary) {
      result.push_back(square_from_file_rank(
          file + primary_file_delta * primary + secondary_file_delta * secondary,
          rank + primary_rank_delta * primary + secondary_rank_delta * secondary));
    }
  }
  return result;
}

[[nodiscard]] std::vector<board_core::Square> edge_plus_x(int file, int rank, int file_delta,
                                                          int rank_delta, int first_x_file,
                                                          int first_x_rank, int second_x_file,
                                                          int second_x_rank) {
  std::vector<board_core::Square> result = line(file, rank, file_delta, rank_delta, 8);
  result.push_back(square_from_file_rank(first_x_file, first_x_rank));
  result.push_back(square_from_file_rank(second_x_file, second_x_rank));
  return result;
}

[[nodiscard]] std::vector<board_core::Square> corner_wing(int file, int rank, int edge_file_delta,
                                                          int edge_rank_delta,
                                                          int inside_file_delta,
                                                          int inside_rank_delta) {
  return {
      square_from_file_rank(file, rank),
      square_from_file_rank(file + edge_file_delta, rank + edge_rank_delta),
      square_from_file_rank(file + edge_file_delta * 2, rank + edge_rank_delta * 2),
      square_from_file_rank(file + edge_file_delta * 3, rank + edge_rank_delta * 3),
      square_from_file_rank(file + inside_file_delta, rank + inside_rank_delta),
      square_from_file_rank(file + edge_file_delta + inside_file_delta,
                            rank + edge_rank_delta + inside_rank_delta),
      square_from_file_rank(file + edge_file_delta * 2 + inside_file_delta,
                            rank + edge_rank_delta * 2 + inside_rank_delta),
      square_from_file_rank(file + edge_file_delta + inside_file_delta * 2,
                            rank + edge_rank_delta + inside_rank_delta * 2),
  };
}

[[nodiscard]] std::vector<board_core::Square>
diagonal_corner(int file, int rank, int diagonal_file_delta, int diagonal_rank_delta,
                int edge_file_delta, int edge_rank_delta, int side_file_delta,
                int side_rank_delta) {
  return {
      square_from_file_rank(file, rank),
      square_from_file_rank(file + diagonal_file_delta, rank + diagonal_rank_delta),
      square_from_file_rank(file + diagonal_file_delta * 2, rank + diagonal_rank_delta * 2),
      square_from_file_rank(file + diagonal_file_delta * 3, rank + diagonal_rank_delta * 3),
      square_from_file_rank(file + diagonal_file_delta * 4, rank + diagonal_rank_delta * 4),
      square_from_file_rank(file + diagonal_file_delta * 5, rank + diagonal_rank_delta * 5),
      square_from_file_rank(file + edge_file_delta, rank + edge_rank_delta),
      square_from_file_rank(file + side_file_delta, rank + side_rank_delta),
  };
}

[[nodiscard]] CatalogPattern
catalog_pattern(std::string id, std::vector<std::vector<board_core::Square>> instances,
                PatternSymmetryPolicy symmetry_policy = PatternSymmetryPolicy::none) {
  return CatalogPattern{
      .id = std::move(id),
      .instances = std::move(instances),
      .symmetry_policy = symmetry_policy,
  };
}

[[nodiscard]] PatternCatalog make_fixed_catalog(std::string id, PatternSymmetryPolicy edge_symmetry,
                                                PatternSymmetryPolicy corner_symmetry) {
  return PatternCatalog{
      .id = std::move(id),
      .patterns =
          {
              catalog_pattern("edge-8",
                              {
                                  line(0, 0, 1, 0, 8),
                                  line(0, 7, 1, 0, 8),
                                  line(0, 0, 0, 1, 8),
                                  line(7, 0, 0, 1, 8),
                              },
                              edge_symmetry),
              catalog_pattern("corner-3x3",
                              {
                                  band(0, 0, 1, 0, 0, 1, 3, 3),
                                  band(7, 0, -1, 0, 0, 1, 3, 3),
                                  band(0, 7, 1, 0, 0, -1, 3, 3),
                                  band(7, 7, -1, 0, 0, -1, 3, 3),
                              },
                              corner_symmetry),
          },
  };
}

[[nodiscard]] PatternCatalog make_buro_lite_catalog() {
  return PatternCatalog{
      .id = "pattern-v1-buro-lite",
      .patterns =
          {
              catalog_pattern("edge-8",
                              {
                                  line(0, 0, 1, 0, 8),
                                  line(0, 7, 1, 0, 8),
                                  line(0, 0, 0, 1, 8),
                                  line(7, 0, 0, 1, 8),
                              }),
              catalog_pattern("near-edge-8",
                              {
                                  line(0, 1, 1, 0, 8),
                                  line(0, 6, 1, 0, 8),
                                  line(1, 0, 0, 1, 8),
                                  line(6, 0, 0, 1, 8),
                              }),
              catalog_pattern("diagonal-8",
                              {
                                  line(0, 0, 1, 1, 8),
                                  line(7, 0, -1, 1, 8),
                              }),
              catalog_pattern("diagonal-7",
                              {
                                  line(1, 0, 1, 1, 7),
                                  line(0, 1, 1, 1, 7),
                                  line(6, 0, -1, 1, 7),
                                  line(7, 1, -1, 1, 7),
                              }),
              catalog_pattern("corner-2x5",
                              {
                                  band(0, 0, 1, 0, 0, 1, 5, 2),
                                  band(0, 0, 0, 1, 1, 0, 5, 2),
                                  band(7, 0, -1, 0, 0, 1, 5, 2),
                                  band(7, 0, 0, 1, -1, 0, 5, 2),
                                  band(0, 7, 1, 0, 0, -1, 5, 2),
                                  band(0, 7, 0, -1, 1, 0, 5, 2),
                                  band(7, 7, -1, 0, 0, -1, 5, 2),
                                  band(7, 7, 0, -1, -1, 0, 5, 2),
                              }),
              catalog_pattern("corner-3x3",
                              {
                                  band(0, 0, 1, 0, 0, 1, 3, 3),
                                  band(7, 0, -1, 0, 0, 1, 3, 3),
                                  band(0, 7, 1, 0, 0, -1, 3, 3),
                                  band(7, 7, -1, 0, 0, -1, 3, 3),
                              }),
          },
  };
}

[[nodiscard]] PatternCatalog make_endgame_lite_catalog() {
  PatternCatalog catalog = make_buro_lite_catalog();
  catalog.id = "pattern-v2-endgame-lite";
  catalog.patterns.push_back(catalog_pattern("corner-2x4-8", {
                                                                 band(0, 0, 1, 0, 0, 1, 4, 2),
                                                                 band(0, 0, 0, 1, 1, 0, 4, 2),
                                                                 band(7, 0, -1, 0, 0, 1, 4, 2),
                                                                 band(7, 0, 0, 1, -1, 0, 4, 2),
                                                                 band(0, 7, 1, 0, 0, -1, 4, 2),
                                                                 band(0, 7, 0, -1, 1, 0, 4, 2),
                                                                 band(7, 7, -1, 0, 0, -1, 4, 2),
                                                                 band(7, 7, 0, -1, -1, 0, 4, 2),
                                                             }));
  catalog.patterns.push_back(
      catalog_pattern("edge-plus-x-10", {
                                            edge_plus_x(0, 0, 1, 0, 1, 1, 6, 1),
                                            edge_plus_x(0, 7, 1, 0, 1, 6, 6, 6),
                                            edge_plus_x(0, 0, 0, 1, 1, 1, 1, 6),
                                            edge_plus_x(7, 0, 0, 1, 6, 1, 6, 6),
                                        }));
  catalog.patterns.push_back(catalog_pattern("corner-wing-8", {
                                                                  corner_wing(0, 0, 1, 0, 0, 1),
                                                                  corner_wing(0, 0, 0, 1, 1, 0),
                                                                  corner_wing(7, 0, -1, 0, 0, 1),
                                                                  corner_wing(7, 0, 0, 1, -1, 0),
                                                                  corner_wing(0, 7, 1, 0, 0, -1),
                                                                  corner_wing(0, 7, 0, -1, 1, 0),
                                                                  corner_wing(7, 7, -1, 0, 0, -1),
                                                                  corner_wing(7, 7, 0, -1, -1, 0),
                                                              }));
  catalog.patterns.push_back(
      catalog_pattern("near-edge-segment-8", {
                                                 band(1, 1, 1, 0, 0, 1, 4, 2),
                                                 band(3, 1, 1, 0, 0, 1, 4, 2),
                                                 band(1, 6, 1, 0, 0, -1, 4, 2),
                                                 band(3, 6, 1, 0, 0, -1, 4, 2),
                                                 band(1, 1, 0, 1, 1, 0, 4, 2),
                                                 band(1, 3, 0, 1, 1, 0, 4, 2),
                                                 band(6, 1, 0, 1, -1, 0, 4, 2),
                                                 band(6, 3, 0, 1, -1, 0, 4, 2),
                                             }));
  catalog.patterns.push_back(
      catalog_pattern("diagonal-corner-8", {
                                               diagonal_corner(0, 0, 1, 1, 1, 0, 0, 1),
                                               diagonal_corner(7, 0, -1, 1, -1, 0, 0, 1),
                                               diagonal_corner(0, 7, 1, -1, 1, 0, 0, -1),
                                               diagonal_corner(7, 7, -1, -1, -1, 0, 0, -1),
                                           }));
  return catalog;
}

[[nodiscard]] PatternCatalog make_line_complete_catalog() {
  PatternCatalog catalog = make_endgame_lite_catalog();
  catalog.id = "pattern-v3-line-complete";
  catalog.patterns.push_back(catalog_pattern("inner-line-8-outer", {
                                                                       line(0, 2, 1, 0, 8),
                                                                       line(0, 5, 1, 0, 8),
                                                                       line(2, 0, 0, 1, 8),
                                                                       line(5, 0, 0, 1, 8),
                                                                   }));
  catalog.patterns.push_back(catalog_pattern("inner-line-8-center", {
                                                                        line(0, 3, 1, 0, 8),
                                                                        line(0, 4, 1, 0, 8),
                                                                        line(3, 0, 0, 1, 8),
                                                                        line(4, 0, 0, 1, 8),
                                                                    }));
  catalog.patterns.push_back(catalog_pattern("diagonal-6", {
                                                               line(2, 0, 1, 1, 6),
                                                               line(0, 2, 1, 1, 6),
                                                               line(5, 0, -1, 1, 6),
                                                               line(7, 2, -1, 1, 6),
                                                           }));
  catalog.patterns.push_back(catalog_pattern("diagonal-5", {
                                                               line(3, 0, 1, 1, 5),
                                                               line(0, 3, 1, 1, 5),
                                                               line(4, 0, -1, 1, 5),
                                                               line(7, 3, -1, 1, 5),
                                                           }));
  catalog.patterns.push_back(catalog_pattern("diagonal-4", {
                                                               line(4, 0, 1, 1, 4),
                                                               line(0, 4, 1, 1, 4),
                                                               line(3, 0, -1, 1, 4),
                                                               line(7, 4, -1, 1, 4),
                                                           }));
  return catalog;
}

[[nodiscard]] const PatternCatalog& fixed_catalog() {
  static const PatternCatalog catalog = make_fixed_catalog(
      "fixed-pattern-fixture-v1", PatternSymmetryPolicy::none, PatternSymmetryPolicy::none);
  return catalog;
}

[[nodiscard]] const PatternCatalog& symmetry_aware_fixed_catalog() {
  static const PatternCatalog catalog =
      make_fixed_catalog("fixed-pattern-fixture-v1-symmetry-aware", PatternSymmetryPolicy::reverse,
                         PatternSymmetryPolicy::square_d4);
  return catalog;
}

[[nodiscard]] const PatternCatalog& buro_lite_catalog() {
  static const PatternCatalog catalog = make_buro_lite_catalog();
  return catalog;
}

[[nodiscard]] const PatternCatalog& endgame_lite_catalog() {
  static const PatternCatalog catalog = make_endgame_lite_catalog();
  return catalog;
}

[[nodiscard]] const PatternCatalog& line_complete_catalog() {
  static const PatternCatalog catalog = make_line_complete_catalog();
  return catalog;
}

[[nodiscard]] PatternSet pattern_set_from_catalog(const PatternCatalog& catalog) {
  PatternSet pattern_set{.id = catalog.id};
  pattern_set.patterns.reserve(catalog.patterns.size());
  for (const CatalogPattern& pattern : catalog.patterns) {
    assert(!pattern.instances.empty());
    assert(pattern.instances.front().size() <= kMaxPatternLengthForUint32Size);
    pattern_set.patterns.push_back(PatternDefinition{
        .id = pattern.id,
        .length = static_cast<std::uint8_t>(pattern.instances.front().size()),
        .squares = pattern.instances.front(),
        .allow_duplicate_squares = pattern.allow_duplicate_squares,
        .symmetry_policy = pattern.symmetry_policy,
    });
  }
  return pattern_set;
}

[[nodiscard]] PatternFeatureSet feature_set_from_catalog(const PatternCatalog& catalog) {
  PatternFeatureSet feature_set{.id = catalog.id};
  feature_set.tables.reserve(catalog.patterns.size());
  for (const CatalogPattern& pattern : catalog.patterns) {
    assert(!pattern.instances.empty());
    assert(pattern.instances.front().size() <= kMaxPatternLengthForUint32Size);
    feature_set.tables.push_back(PatternFeatureTable{
        .pattern_id = pattern.id,
        .pattern_length = static_cast<std::uint8_t>(pattern.instances.front().size()),
        .instances = pattern.instances,
    });
  }
  return feature_set;
}

} // namespace

const PatternSet& fixed_pattern_set_fixture() noexcept {
  static const PatternSet pattern_set = pattern_set_from_catalog(fixed_catalog());
  return pattern_set;
}

const PatternSet& symmetry_aware_fixed_pattern_set_fixture() noexcept {
  static const PatternSet pattern_set = pattern_set_from_catalog(symmetry_aware_fixed_catalog());
  return pattern_set;
}

const PatternSet& buro_lite_pattern_set() noexcept {
  static const PatternSet pattern_set = pattern_set_from_catalog(buro_lite_catalog());
  return pattern_set;
}

const PatternSet& endgame_lite_pattern_set() noexcept {
  static const PatternSet pattern_set = pattern_set_from_catalog(endgame_lite_catalog());
  return pattern_set;
}

const PatternSet& line_complete_pattern_set() noexcept {
  static const PatternSet pattern_set = pattern_set_from_catalog(line_complete_catalog());
  return pattern_set;
}

PatternFeatureSet tiny_pattern_feature_set_fixture() {
  PatternCatalog catalog = fixed_catalog();
  catalog.id = "tiny-pattern-v1";
  return feature_set_from_catalog(catalog);
}

PatternFeatureSet buro_lite_pattern_feature_set() {
  return feature_set_from_catalog(buro_lite_catalog());
}

PatternFeatureSet endgame_lite_pattern_feature_set() {
  return feature_set_from_catalog(endgame_lite_catalog());
}

PatternFeatureSet line_complete_pattern_feature_set() {
  return feature_set_from_catalog(line_complete_catalog());
}

} // namespace vibe_othello::evaluation
