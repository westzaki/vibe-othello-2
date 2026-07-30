#pragma once

#include <cstdint>
#include <span>
#include <string>

namespace vibe_othello::evaluation::pattern_checksum_internal {

[[nodiscard]] std::uint32_t crc32(std::span<const std::uint8_t> bytes) noexcept;

[[nodiscard]] std::string runtime_checksum_string(std::span<const std::uint8_t> artifact);

} // namespace vibe_othello::evaluation::pattern_checksum_internal
