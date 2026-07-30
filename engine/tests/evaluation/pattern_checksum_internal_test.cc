#include "../../src/evaluation/pattern_checksum_internal.h"

#include <array>
#include <catch2/catch_test_macros.hpp>
#include <cstdint>
#include <vector>

namespace vibe_othello::evaluation::pattern_checksum_internal {
namespace {

TEST_CASE("pattern CRC32 matches standard check vectors") {
  constexpr std::array<std::uint8_t, 9> kCheck{
      '1', '2', '3', '4', '5', '6', '7', '8', '9',
  };

  REQUIRE(crc32({}) == 0x0000'0000U);
  REQUIRE(crc32(kCheck) == 0xCBF4'3926U);
}

TEST_CASE("pattern runtime checksum excludes the trailing checksum field") {
  std::vector<std::uint8_t> artifact{'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  artifact.insert(artifact.end(), sizeof(std::uint32_t), 0xFFU);

  REQUIRE(runtime_checksum_string(artifact) == "0xcbf43926");
  REQUIRE(runtime_checksum_string(std::array<std::uint8_t, 4>{}) == "0x00000000");
  REQUIRE(runtime_checksum_string(std::array<std::uint8_t, 3>{}) == "");
}

} // namespace
} // namespace vibe_othello::evaluation::pattern_checksum_internal
