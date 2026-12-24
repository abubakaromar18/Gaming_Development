#include "core/Color.hpp"

#include <array>
#include <cmath>
#include <utility>

namespace bmf {

namespace {

std::optional<int> hexDigit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return std::nullopt;
}

std::uint8_t toByte(float unit) {
    const float clamped = unit < 0.0f ? 0.0f : (unit > 1.0f ? 1.0f : unit);
    return static_cast<std::uint8_t>(std::lround(clamped * 255.0f));
}

constexpr std::array<std::pair<std::string_view, Color>, 10> kNamedColors{{
    {"white", {255, 255, 255, 255}},
    {"black", {0, 0, 0, 255}},
    {"red", {235, 64, 52, 255}},
    {"green", {92, 200, 92, 255}},
    {"blue", {80, 140, 255, 255}},
    {"yellow", {250, 220, 70, 255}},
    {"gold", {255, 196, 60, 255}},
    {"cyan", {90, 220, 230, 255}},
    {"magenta", {220, 90, 220, 255}},
    {"gray", {150, 150, 160, 255}},
}};

} // namespace

std::optional<Color> parseColor(std::string_view text) {
    for (const auto& [name, color] : kNamedColors) {
        if (text == name) return color;
    }
    if (text.empty() || text.front() != '#') return std::nullopt;
    text.remove_prefix(1);

    std::array<int, 8> digits{};
    if (text.size() != 3 && text.size() != 6 && text.size() != 8) return std::nullopt;
    for (std::size_t i = 0; i < text.size(); ++i) {
        const auto d = hexDigit(text[i]);
        if (!d) return std::nullopt;
        digits[i] = *d;
    }

    auto pair = [&](std::size_t i) { return static_cast<std::uint8_t>(digits[i] * 16 + digits[i + 1]); };
    if (text.size() == 3) {
        // "#f80" expands each nibble: f -> ff, 8 -> 88, 0 -> 00.
        return Color{static_cast<std::uint8_t>(digits[0] * 17), static_cast<std::uint8_t>(digits[1] * 17),
                     static_cast<std::uint8_t>(digits[2] * 17), 255};
    }
    Color c{pair(0), pair(2), pair(4), 255};
    if (text.size() == 8) c.a = pair(6);
    return c;
}

Color hsvToRgb(float h, float s, float v, std::uint8_t alpha) {
    h = h - std::floor(h);
    const float scaled = h * 6.0f;
    const int sector = static_cast<int>(scaled) % 6;
    const float f = scaled - std::floor(scaled);
    const float p = v * (1.0f - s);
    const float q = v * (1.0f - s * f);
    const float t = v * (1.0f - s * (1.0f - f));
    float r = v, g = t, b = p;
    switch (sector) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
    }
    return {toByte(r), toByte(g), toByte(b), alpha};
}

} // namespace bmf
