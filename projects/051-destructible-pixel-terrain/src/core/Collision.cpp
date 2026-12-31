#include "core/Collision.hpp"

#include <cmath>
#include <limits>
#include <stdexcept>

namespace terrain {

int countSolidInCircle(const TerrainMask& mask, Vec2 c, float r) {
    int count = 0;
    forEachCircleSpan(c, r, [&](int y, int x0, int x1) { count += mask.countSolidInSpan(y, x0, x1); });
    return count;
}

bool circleOverlaps(const TerrainMask& mask, Vec2 c, float r) {
    if (!(r > 0.0f)) return false;
    // Same rows as forEachCircleSpan, clipped to the map, with an early exit.
    const int y0 = std::max(circleFirstRow(c, r), 0);
    const int y1 = std::min(circleLastRow(c, r), mask.height() - 1);
    for (int y = y0; y <= y1; ++y) {
        int x0 = 0, x1 = 0;
        if (circleRowSpan(c, r, y, x0, x1) && mask.countSolidInSpan(y, x0, x1) > 0) return true;
    }
    return false;
}

Vec2 surfaceNormal(const TerrainMask& mask, Vec2 c, float r) {
    Vec2 sum;
    forEachCircleSpan(c, r, [&](int y, int x0, int x1) {
        if (mask.countSolidInSpan(y, x0, x1) == 0) return;
        for (int x = std::max(x0, 0); x < std::min(x1, mask.width()); ++x) {
            if (mask.solid(x, y)) {
                sum += c - Vec2{static_cast<float>(x) + 0.5f, static_cast<float>(y) + 0.5f};
            }
        }
    });
    return normalized(sum);
}

RayHit raycast(const TerrainMask& mask, Vec2 origin, Vec2 dir, float maxDistance) {
    if (!(maxDistance >= 0.0f) || !std::isfinite(maxDistance)) {
        throw std::invalid_argument("raycast maxDistance must be finite and >= 0");
    }
    dir = normalized(dir);
    if (lengthSq(dir) == 0.0f) throw std::invalid_argument("raycast direction must be non-zero");

    int cx = floorToInt(origin.x);
    int cy = floorToInt(origin.y);
    if (mask.solid(cx, cy)) return {true, 0.0f, origin, {cx, cy}, {}};

    constexpr float kInf = std::numeric_limits<float>::infinity();
    const int stepX = dir.x > 0.0f ? 1 : -1;
    const int stepY = dir.y > 0.0f ? 1 : -1;
    const float fx = origin.x - static_cast<float>(cx);
    const float fy = origin.y - static_cast<float>(cy);
    // Distance along the ray to the first vertical / horizontal cell edge,
    // and the distance between successive edges.
    float tMaxX = dir.x != 0.0f ? (dir.x > 0.0f ? 1.0f - fx : fx) / std::abs(dir.x) : kInf;
    float tMaxY = dir.y != 0.0f ? (dir.y > 0.0f ? 1.0f - fy : fy) / std::abs(dir.y) : kInf;
    const float tDeltaX = dir.x != 0.0f ? 1.0f / std::abs(dir.x) : kInf;
    const float tDeltaY = dir.y != 0.0f ? 1.0f / std::abs(dir.y) : kInf;

    while (true) {
        float t;
        Vec2 normal;
        if (tMaxX < tMaxY) {
            cx += stepX;
            t = tMaxX;
            tMaxX += tDeltaX;
            normal = {static_cast<float>(-stepX), 0.0f};
        } else {
            cy += stepY;
            t = tMaxY;
            tMaxY += tDeltaY;
            normal = {0.0f, static_cast<float>(-stepY)};
        }
        if (t > maxDistance) return {};
        if (mask.solid(cx, cy)) return {true, t, origin + dir * t, {cx, cy}, normal};
    }
}

std::optional<float> rayCircle(Vec2 origin, Vec2 dir, float maxDistance, Vec2 centre, float radius) {
    const Vec2 m = origin - centre;
    const float c = dot(m, m) - radius * radius;
    if (c <= 0.0f) return 0.0f;
    const float b = dot(m, dir);
    if (b > 0.0f) return std::nullopt;  // outside and pointing away
    const float disc = b * b - c;
    if (disc < 0.0f) return std::nullopt;
    const float t = -b - std::sqrt(disc);
    if (t > maxDistance) return std::nullopt;
    return t;
}

} // namespace terrain
