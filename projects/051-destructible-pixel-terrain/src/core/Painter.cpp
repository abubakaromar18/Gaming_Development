#include "core/Painter.hpp"

#include <algorithm>
#include <stdexcept>

#include "core/Rng.hpp"

namespace terrain {

namespace {

std::uint8_t channel(int v) { return static_cast<std::uint8_t>(std::clamp(v, 0, 255)); }

Rgba rgb(int r, int g, int b) { return {channel(r), channel(g), channel(b), 255}; }

} // namespace

Rgba Painter::colourAt(const TerrainMask& mask, int x, int y) const {
    if (!mask.solid(x, y)) return {};
    const int noise = static_cast<int>(hashCell(x, y, seed_) & 0x1F) - 16;  // -16..15

    if (mask.fixed(x, y)) {
        const int v = 92 + noise / 2;
        return rgb(v, v + 2, v + 8);
    }

    int depth = 0;  // solid pixels directly above, up to kShadeDepth
    while (depth < kShadeDepth && mask.solid(x, y - depth - 1)) ++depth;
    if (depth < kShadeDepth && y - depth - 1 >= 0) {
        // Grass: brightest on the very top pixel.
        const int lift = (kShadeDepth - depth) * 14;
        return rgb(58 + noise / 2 + lift / 3, 140 + noise + lift, 52 + noise / 2);
    }

    // Dirt, darkening with depth into the map, with a shadowed underside
    // wherever a cave opens below.
    const int gradient = (y * 40) / std::max(mask.height(), 1);
    int r = 132 + noise - gradient;
    int g = 88 + noise / 2 - gradient;
    int b = 52 + noise / 3 - gradient / 2;
    if (!mask.solid(x, y + 1) && y + 1 < mask.height()) {
        r -= 38;
        g -= 30;
        b -= 18;
    }
    return rgb(r, g, b);
}

void Painter::paintRegion(const TerrainMask& mask, IRect region, std::span<Rgba> out) const {
    const auto needed = static_cast<std::size_t>(std::max(region.w, 0)) * static_cast<std::size_t>(std::max(region.h, 0));
    if (out.size() < needed) throw std::invalid_argument("paintRegion: output buffer too small");
    std::size_t i = 0;
    for (int y = region.y; y < region.bottom(); ++y) {
        for (int x = region.x; x < region.right(); ++x) out[i++] = colourAt(mask, x, y);
    }
}

Rgba Painter::debrisColour(std::uint8_t shade) {
    const int s = shade % 32;
    return rgb(120 + s, 82 + s / 2, 48 + s / 3);
}

} // namespace terrain
