#include "pattern_checksum_internal.h"

#include <iomanip>
#include <sstream>

namespace vibe_othello::evaluation::pattern_checksum_internal {
namespace {

inline constexpr std::uint32_t kCrc32Initial = 0xFFFF'FFFFU;
inline constexpr std::uint32_t kCrc32Polynomial = 0xEDB8'8320U;

} // namespace

std::uint32_t crc32(std::span<const std::uint8_t> bytes) noexcept {
  std::uint32_t crc = kCrc32Initial;
  for (const std::uint8_t byte : bytes) {
    crc ^= byte;
    for (int bit = 0; bit < 8; ++bit) {
      const std::uint32_t mask = 0U - (crc & 1U);
      crc = (crc >> 1U) ^ (kCrc32Polynomial & mask);
    }
  }
  return ~crc;
}

std::string runtime_checksum_string(std::span<const std::uint8_t> artifact) {
  if (artifact.size() < sizeof(std::uint32_t)) {
    return {};
  }
  std::ostringstream output;
  output << "0x" << std::hex << std::nouppercase << std::setfill('0') << std::setw(8)
         << crc32(artifact.first(artifact.size() - sizeof(std::uint32_t)));
  return output.str();
}

} // namespace vibe_othello::evaluation::pattern_checksum_internal
