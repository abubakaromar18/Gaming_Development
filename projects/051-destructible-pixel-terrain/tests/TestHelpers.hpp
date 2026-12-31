#pragma once

#include "core/Math.hpp"
#include "core/TerrainMask.hpp"

namespace terrain::test {

// Flat ground from row `groundY` down, with `bedrockRows` of fixed pixels at the bottom.
inline TerrainMask flatGround(int w, int h, int groundY, int bedrockRows = 2) {
    TerrainMask m(w, h);
    for (int y = groundY; y < h; ++y) m.fillSpan(y, 0, w);
    for (int y = h - bedrockRows; y < h; ++y) {
        for (int x = 0; x < w; ++x) m.setFixed(x, y);
    }
    m.takeDirtyRegions();
    return m;
}

// Reference definition of "inside the circle", written out independently of
// the library: the pixel centre is within r.
inline bool insideCircle(int x, int y, Vec2 c, float r) {
    const float dx = static_cast<float>(x) + 0.5f - c.x;
    const float dy = static_cast<float>(y) + 0.5f - c.y;
    return dx * dx + dy * dy <= r * r;
}

// Fills a solid rectangle [x0, x1) × [y0, y1).
inline void fillRect(TerrainMask& m, int x0, int y0, int x1, int y1) {
    for (int y = y0; y < y1; ++y) m.fillSpan(y, x0, x1);
}

} // namespace terrain::test
