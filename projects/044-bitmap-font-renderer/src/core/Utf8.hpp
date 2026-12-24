#pragma once

#include <cstddef>
#include <string>
#include <string_view>
#include <vector>

namespace bmf {

inline constexpr char32_t kReplacementChar = 0xFFFD;

// One decoded code point and the byte offset where it started, so parse
// diagnostics can point back into the original markup.
struct DecodedChar {
    char32_t codepoint;
    std::size_t offset;
};

// Decodes UTF-8. Malformed sequences (bad lead byte, truncated sequence,
// overlong encoding, surrogate, > U+10FFFF) become U+FFFD and decoding resumes
// at the next byte, the same recovery browsers use.
std::vector<DecodedChar> decodeUtf8(std::string_view text);

void appendUtf8(std::string& out, char32_t codepoint);

} // namespace bmf
