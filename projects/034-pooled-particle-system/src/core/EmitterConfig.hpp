#pragma once

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "core/Curve.hpp"
#include "core/Math.hpp"
#include "core/Rng.hpp"

namespace fx {

// A [min, max] range sampled uniformly once per particle at spawn time.
struct Range {
    float min = 0.0f;
    float max = 0.0f;

    static constexpr Range fixed(float v) { return {v, v}; }
    float sample(Rng& rng) const { return rng.uniform(min, max); }
};

// A burst emits a random number of particles at once, `time` seconds into
// each emitter cycle. With cycles > 1 it repeats every `interval` seconds
// (e.g. a three-stage firework). This is the "Bursts" list from Unity's
// Shuriken and the "Spawn Burst Instantaneous" module in Unreal's Niagara.
struct Burst {
    double time = 0.0;
    std::uint32_t minCount = 0;
    std::uint32_t maxCount = 0;
    std::uint32_t cycles = 1;
    double interval = 0.0;
};

enum class ShapeKind { Point, Circle, Box };

// Where, relative to the emitter, a new particle appears.
struct SpawnShape {
    ShapeKind kind = ShapeKind::Point;
    float radius = 0.0f;     // Circle
    Vec2 halfExtents{};      // Box

    static constexpr SpawnShape point() { return {}; }
    static constexpr SpawnShape circle(float r) { return {ShapeKind::Circle, r, {}}; }
    static constexpr SpawnShape box(float halfW, float halfH) { return {ShapeKind::Box, 0.0f, {halfW, halfH}}; }

    Vec2 sample(Rng& rng) const;
};

// Cone: fly along `angle` +/- spread/2 (screen space: +x right, +y down).
// Radial: fly away from the emitter, the natural choice for explosions.
enum class DirectionMode { Cone, Radial };

// Rendering hints. They are plain data so the core stays renderer-agnostic;
// a platform layer decides what "additive" or "square" means.
enum class BlendMode { Alpha, Additive };
enum class ParticleShape { SoftDot, Square };

// The *definition* of an effect (shared, read-only, flyweight). Many emitter
// instances can play the same definition at different positions.
struct EmitterConfig {
    static constexpr std::size_t kMaxBursts = 8;

    std::string name = "effect";

    // Timeline. A non-looping emitter finishes after `duration` seconds; a
    // looping one restarts its burst schedule every `duration` seconds.
    double duration = 1.0;
    bool looping = false;

    // Emission: a continuous rate (particles/second) plus optional bursts.
    float rate = 0.0f;
    std::vector<Burst> bursts;

    // Initial state, sampled per particle.
    SpawnShape shape = SpawnShape::point();
    DirectionMode direction = DirectionMode::Cone;
    float angle = 0.0f;   // radians, Cone only
    float spread = 0.0f;  // radians, full cone width
    Range speed = Range::fixed(100.0f);
    Range lifetime = Range::fixed(1.0f);
    Range startSize = Range::fixed(8.0f);
    Range rotation = Range::fixed(0.0f);
    Range spin = Range::fixed(0.0f);  // radians/second

    // Forces.
    Vec2 gravity{};      // units/second^2
    float drag = 0.0f;   // exponential velocity damping, 1/second

    // Over-lifetime curves (t = age / lifetime).
    Curve sizeOverLife = Curve::constant(1.0f);
    Gradient colorOverLife = Gradient::constant(Color4{});

    // Optional per-particle start tint, picked at a random point of this
    // gradient ("random color from gradient"), multiplied with colorOverLife.
    std::optional<Gradient> startTint;

    BlendMode blend = BlendMode::Alpha;
    ParticleShape particleShape = ParticleShape::SoftDot;

    // Throws std::invalid_argument naming the first bad field. Called once
    // when an effect is registered, so the simulation can trust the numbers.
    void validate() const;
};

} // namespace fx
