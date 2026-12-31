#pragma once

#include <cstdint>
#include <span>

#include "core/Math.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

// 8-bit RGBA in memory order, matching raylib's PIXELFORMAT_UNCOMPRESSED_R8G8B8A8.
struct Rgba {
    std::uint8_t r = 0;
    std::uint8_t g = 0;
    std::uint8_t b = 0;
    std::uint8_t a = 0;
    friend bool operator==(Rgba, Rgba) = default;
};

// Turns the bitmask into colours, procedurally: no texture assets.
//
// The colour of a pixel depends on its neighbourhood: ground with open air
// within kShadeDepth pixels above it is grass, ground with air just below it
// is a darker cave ceiling, deeper ground is dirt with per-pixel noise, and
// bedrock is grey stone. Because of that, a change at one pixel can recolour
// pixels up to kShadeDepth away, which is why the mask is created with
// dirtyMargin = kShadeDepth.
class Painter {
public:
    static constexpr int kShadeDepth = 4;

    explicit Painter(std::uint64_t seed) : seed_(seed) {}

    Rgba colourAt(const TerrainMask& mask, int x, int y) const;

    // Writes region.w × region.h pixels, row-major, into out (which must be
    // at least that big). Air is fully transparent so a sky can show through.
    void paintRegion(const TerrainMask& mask, IRect region, std::span<Rgba> out) const;

    // Colour of a debris grain with the given shade.
    static Rgba debrisColour(std::uint8_t shade);

private:
    std::uint64_t seed_;
};

} // namespace terrain
