#pragma once

#include <cstdint>
#include <vector>

#include "core/Math.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

// A 4-connected group of solid pixels with no path to an anchor.
struct Island {
    std::vector<Pixel> pixels;
    IRect bounds;
};

// Finds ground that an explosion has cut loose.
//
// A pixel is anchored when its 4-connected component touches bedrock (a fixed
// pixel) or the bottom row of the map. Anything else is floating and should
// fall. Diagonal contact deliberately doesn't count: a bridge held up by a
// single diagonal pixel looks broken, so it collapses.
//
// Only components that touch the changed region can have lost their anchor,
// so a search seeds from solid pixels in that region and flood-fills outward.
// Each fill stops as soon as it reaches an anchor, or once it has grown past
// `maxPixels` (it's then assumed anchored). That bounds the cost of an
// explosion by the crater, not by the map: a huge connected continent is
// never walked in full.
class IslandFinder {
public:
    std::vector<Island> findFloating(const TerrainMask& mask, IRect region, int maxPixels);

    // Unbounded search over the whole map: used after generation, and by tests
    // as the ground truth for the bounded version.
    std::vector<Island> findAllFloating(const TerrainMask& mask);

    // Total pixels visited by the last search: the measure benchmarks report.
    std::size_t lastVisited() const { return lastVisited_; }

private:
    // Per-pixel visit stamps. Each flood fill gets a fresh stamp, so the
    // buffer never needs clearing between searches.
    std::vector<std::uint32_t> stamps_;
    std::uint32_t nextStamp_ = 1;
    std::vector<Pixel> stack_;
    std::size_t lastVisited_ = 0;
};

// Clears every island pixel from the mask (islands never contain fixed pixels).
int removeIslands(TerrainMask& mask, const std::vector<Island>& islands);

} // namespace terrain
