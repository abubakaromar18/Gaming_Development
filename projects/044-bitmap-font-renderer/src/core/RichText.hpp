#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#include "core/Color.hpp"

namespace bmf {

// Per-glyph animation flags, combined as a bit set.
enum Effect : std::uint8_t {
    kEffectNone = 0,
    kEffectWave = 1 << 0,     // bob up and down on a travelling sine wave
    kEffectShake = 1 << 1,    // jitter by a seeded, per-glyph random offset
    kEffectRainbow = 1 << 2,  // cycle hue over time and along the text
};

struct TextStyle {
    Color color{};
    float scale = 1.0f;  // integer scales keep pixel fonts crisp; any value works
    std::uint8_t effects = kEffectNone;

    friend bool operator==(const TextStyle&, const TextStyle&) = default;
};

// One code point with the style that was active where it appeared.
struct StyledChar {
    char32_t codepoint = 0;
    TextStyle style{};
    float pauseBefore = 0.0f;     // seconds the typewriter waits before this char
    std::size_t sourceOffset = 0; // byte offset in the markup, for tooling
};

struct Diagnostic {
    std::size_t offset;
    std::string message;
};

struct RichText {
    std::vector<StyledChar> chars;
    std::vector<Diagnostic> diagnostics;
    float trailingPause = 0.0f;  // a [pause] after the last character
};

// Parses inline markup in the style of BBCode:
//
//   [color=gold]...[/color]   named or #rgb / #rrggbb / #rrggbbaa
//   [scale=2]...[/scale]      0.25 .. 8
//   [wave] [shake] [rainbow]  effects, closed with [/wave] etc.
//   [pause=0.4]               typewriter delay before the next character
//   [[                        a literal '['
//
// Tags nest. Closing an outer tag implicitly closes the ones inside it, like
// HTML. The parser never throws: bad markup is rendered as literal text and
// reported in `diagnostics`, because a typo in a dialogue line should show up
// on screen, not crash the game.
RichText parseRichText(std::string_view markup, const TextStyle& baseStyle = {});

// Wraps plain text (no tag parsing) in the given style.
std::vector<StyledChar> plainText(std::string_view utf8, const TextStyle& style = {});

} // namespace bmf
