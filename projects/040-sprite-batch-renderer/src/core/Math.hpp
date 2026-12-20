#pragma once

#include <cstdint>

namespace sb {

struct Vec2 {
    float x = 0.0f;
    float y = 0.0f;

    friend constexpr Vec2 operator+(Vec2 a, Vec2 b) { return {a.x + b.x, a.y + b.y}; }
    friend constexpr Vec2 operator-(Vec2 a, Vec2 b) { return {a.x - b.x, a.y - b.y}; }
    friend constexpr Vec2 operator*(Vec2 a, float s) { return {a.x * s, a.y * s}; }
    friend constexpr bool operator==(Vec2, Vec2) = default;
};

// 8-bit RGBA, straight (non-premultiplied) alpha. Laid out as four bytes so
// a vertex color can be handed to the GPU API without conversion.
struct Color {
    std::uint8_t r = 255;
    std::uint8_t g = 255;
    std::uint8_t b = 255;
    std::uint8_t a = 255;

    friend constexpr bool operator==(Color, Color) = default;
};

// Normalized texture coordinates of a sub-rectangle: (u0, v0) is the
// top-left corner, (u1, v1) the bottom-right. Atlas regions are UvRects.
struct UvRect {
    float u0 = 0.0f;
    float v0 = 0.0f;
    float u1 = 1.0f;
    float v1 = 1.0f;

    friend constexpr bool operator==(UvRect, UvRect) = default;
};

// Axis-aligned bounding box with inclusive edges: two boxes that only touch
// still overlap, so a sprite sitting exactly on the screen edge is kept.
struct Aabb {
    float minX = 0.0f;
    float minY = 0.0f;
    float maxX = 0.0f;
    float maxY = 0.0f;

    constexpr bool overlaps(const Aabb& o) const {
        return minX <= o.maxX && o.minX <= maxX && minY <= o.maxY && o.minY <= maxY;
    }
};

} // namespace sb
