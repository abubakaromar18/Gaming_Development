#pragma once

namespace fx {

inline constexpr float kPi = 3.14159265358979323846f;

constexpr float degrees(float deg) { return deg * kPi / 180.0f; }

struct Vec2 {
    float x = 0.0f;
    float y = 0.0f;
};

constexpr Vec2 operator+(Vec2 a, Vec2 b) { return {a.x + b.x, a.y + b.y}; }
constexpr Vec2 operator-(Vec2 a, Vec2 b) { return {a.x - b.x, a.y - b.y}; }
constexpr Vec2 operator*(Vec2 v, float s) { return {v.x * s, v.y * s}; }

// Straight (non-premultiplied) RGBA in [0, 1]. The default is opaque white,
// the identity for tinting.
struct Color4 {
    float r = 1.0f;
    float g = 1.0f;
    float b = 1.0f;
    float a = 1.0f;
};

constexpr Color4 operator*(Color4 c, Color4 d) { return {c.r * d.r, c.g * d.g, c.b * d.b, c.a * d.a}; }

constexpr float lerp(float a, float b, float t) { return a + (b - a) * t; }

constexpr Vec2 lerp(Vec2 a, Vec2 b, float t) { return {lerp(a.x, b.x, t), lerp(a.y, b.y, t)}; }

constexpr Color4 lerp(Color4 a, Color4 b, float t) {
    return {lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t), lerp(a.a, b.a, t)};
}

} // namespace fx
