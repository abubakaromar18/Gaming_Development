#pragma once

#include <algorithm>
#include <cmath>

namespace terrain {

// World space is measured in terrain pixels with +y pointing down, matching
// the bitmask's row order. Pixel (x, y) covers [x, x+1) × [y, y+1) and its
// centre is (x + 0.5, y + 0.5).
struct Vec2 {
    float x = 0.0f;
    float y = 0.0f;
};

inline Vec2 operator+(Vec2 a, Vec2 b) { return {a.x + b.x, a.y + b.y}; }
inline Vec2 operator-(Vec2 a, Vec2 b) { return {a.x - b.x, a.y - b.y}; }
inline Vec2 operator-(Vec2 a) { return {-a.x, -a.y}; }
inline Vec2 operator*(Vec2 a, float s) { return {a.x * s, a.y * s}; }
inline Vec2 operator*(float s, Vec2 a) { return {a.x * s, a.y * s}; }
inline Vec2& operator+=(Vec2& a, Vec2 b) { a.x += b.x; a.y += b.y; return a; }
inline Vec2& operator-=(Vec2& a, Vec2 b) { a.x -= b.x; a.y -= b.y; return a; }
inline Vec2& operator*=(Vec2& a, float s) { a.x *= s; a.y *= s; return a; }

inline float dot(Vec2 a, Vec2 b) { return a.x * b.x + a.y * b.y; }
inline float lengthSq(Vec2 a) { return dot(a, a); }
inline float length(Vec2 a) { return std::sqrt(lengthSq(a)); }

// Unit vector in the direction of `a`, or the zero vector when `a` is (nearly) zero.
inline Vec2 normalized(Vec2 a) {
    const float len = length(a);
    return len > 1e-6f ? a * (1.0f / len) : Vec2{};
}

inline int floorToInt(float v) { return static_cast<int>(std::floor(v)); }

// Integer cell coordinate.
struct Pixel {
    int x = 0;
    int y = 0;
    friend bool operator==(Pixel, Pixel) = default;
};

// Half-open integer rectangle [x, x+w) × [y, y+h).
struct IRect {
    int x = 0;
    int y = 0;
    int w = 0;
    int h = 0;

    bool empty() const { return w <= 0 || h <= 0; }
    int right() const { return x + w; }
    int bottom() const { return y + h; }
    bool contains(int px, int py) const { return px >= x && px < right() && py >= y && py < bottom(); }
    friend bool operator==(IRect, IRect) = default;
};

inline IRect intersect(IRect a, IRect b) {
    const int x0 = std::max(a.x, b.x);
    const int y0 = std::max(a.y, b.y);
    const int x1 = std::min(a.right(), b.right());
    const int y1 = std::min(a.bottom(), b.bottom());
    if (x1 <= x0 || y1 <= y0) return {};
    return {x0, y0, x1 - x0, y1 - y0};
}

// Smallest integer rect covering a circle (conservatively, by one pixel).
inline IRect circleBounds(Vec2 c, float r) {
    const int x0 = floorToInt(c.x - r) - 1;
    const int y0 = floorToInt(c.y - r) - 1;
    const int x1 = floorToInt(c.x + r) + 2;
    const int y1 = floorToInt(c.y + r) + 2;
    return {x0, y0, x1 - x0, y1 - y0};
}

// Exact "is this pixel in the circle?" test: its centre lies within r of c.
inline bool pixelInCircle(int x, int y, Vec2 c, float r) {
    const float dx = static_cast<float>(x) + 0.5f - c.x;
    const float dy = static_cast<float>(y) + 0.5f - c.y;
    return dx * dx + dy * dy <= r * r;
}

// Row y's run of pixels inside the circle, as columns [x0, x1). Returns false
// if the row has none. The run is found analytically (one square root), then
// its two ends are nudged with pixelInCircle, so the result agrees exactly
// with the per-pixel test even where float rounding would differ.
inline bool circleRowSpan(Vec2 c, float r, int y, int& x0, int& x1) {
    const float dy = static_cast<float>(y) + 0.5f - c.y;
    const float h2 = r * r - dy * dy;
    if (h2 < 0.0f) return false;
    const float half = std::sqrt(h2);
    x0 = static_cast<int>(std::ceil(c.x - half - 0.5f));
    x1 = static_cast<int>(std::floor(c.x + half - 0.5f)) + 1;
    while (pixelInCircle(x0 - 1, y, c, r)) --x0;
    while (x0 < x1 && !pixelInCircle(x0, y, c, r)) ++x0;
    while (pixelInCircle(x1, y, c, r)) ++x1;
    while (x1 > x0 && !pixelInCircle(x1 - 1, y, c, r)) --x1;
    return x0 < x1;
}

// Candidate rows of a circle, padded by one so rounding can't drop an edge row.
inline int circleFirstRow(Vec2 c, float r) { return static_cast<int>(std::floor(c.y - r - 0.5f)); }
inline int circleLastRow(Vec2 c, float r) { return static_cast<int>(std::ceil(c.y + r - 0.5f)); }

// Calls f(y, x0, x1) for every row of pixels whose centres lie inside the
// circle, with [x0, x1) the covered columns. Working in row spans lets the
// bitmask clear or count whole 64-pixel words at once instead of testing
// pixels one by one.
template <class F>
void forEachCircleSpan(Vec2 c, float r, F&& f) {
    if (!(r > 0.0f)) return;
    for (int y = circleFirstRow(c, r); y <= circleLastRow(c, r); ++y) {
        int x0 = 0, x1 = 0;
        if (circleRowSpan(c, r, y, x0, x1)) f(y, x0, x1);
    }
}

} // namespace terrain
