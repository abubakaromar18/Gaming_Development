#pragma once

#include <optional>

#include "core/Math.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

// Collision queries against the bitmask. Bodies are circles; terrain is
// pixels. There is no polygon or mesh to keep in sync with the destruction:
// every query reads the mask as it is right now.

// Number of solid pixels whose centres lie inside the circle (word popcounts).
int countSolidInCircle(const TerrainMask& mask, Vec2 c, float r);

// Same test as countSolidInCircle(...) > 0, but returns at the first hit.
bool circleOverlaps(const TerrainMask& mask, Vec2 c, float r);

// Approximate outward surface normal near c: the normalised sum of vectors
// from each solid pixel within radius r towards c. Flat ground gives (0, -1)
// (up), a wall on the right gives (-1, 0). Returns the zero vector when there
// is no solid pixel in range or the pixels cancel out (fully buried).
Vec2 surfaceNormal(const TerrainMask& mask, Vec2 c, float r);

struct RayHit {
    bool hit = false;
    float distance = 0.0f;
    Vec2 point;
    Pixel cell;
    Vec2 normal;  // face of the cell that was entered, (0,0) if starting inside
};

// Grid traversal (Amanatides & Woo): visits exactly the cells the ray passes
// through, in order, so it can't skip a one-pixel wall the way fixed-step
// marching can. `dir` must be non-zero; it is normalised internally.
RayHit raycast(const TerrainMask& mask, Vec2 origin, Vec2 dir, float maxDistance);

// Distance along a normalised ray to the first intersection with a circle,
// if within maxDistance. A ray starting inside the circle hits at 0.
std::optional<float> rayCircle(Vec2 origin, Vec2 dir, float maxDistance, Vec2 centre, float radius);

} // namespace terrain
