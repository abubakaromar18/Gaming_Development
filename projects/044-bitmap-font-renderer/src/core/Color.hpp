#pragma once

#include <cstdint>
#include <optional>
#include <string_view>

namespace bmf {

// 8-bit RGBA. Glyph atlases are white-on-transparent, so the renderer tints
// each glyph by multiplying with this color (vertex color in SDL_RenderGeometry).
struct Color {
    std::uint8_t r = 255;
    std::uint8_t g = 255;
    std::uint8_t b = 255;
    std::uint8_t a = 255;

    friend bool operator==(const Color&, const Color&) = default;
};

// Parses "#rgb", "#rrggbb", "#rrggbbaa" or a small set of named colors
// ("red", "gold", ...). Returns nullopt for anything else.
std::optional<Color> parseColor(std::string_view text);

// HSV -> RGB with h, s, v in [0, 1]; used by the rainbow text effect.
Color hsvToRgb(float h, float s, float v, std::uint8_t alpha);

} // namespace bmf
