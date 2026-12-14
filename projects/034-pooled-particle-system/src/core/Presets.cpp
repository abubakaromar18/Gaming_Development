#include "core/Presets.hpp"

namespace fx::presets {

namespace {

constexpr Color4 rgba(float r, float g, float b, float a = 1.0f) { return {r, g, b, a}; }

// Screen space: +y is down, so "up" is -90 degrees and gravity is +y.
constexpr float kUp = degrees(-90.0f);

} // namespace

EmitterConfig explosion() {
    EmitterConfig c;
    c.name = "explosion";
    c.duration = 0.5;
    c.bursts = {{.time = 0.0, .minCount = 140, .maxCount = 180}};
    c.shape = SpawnShape::circle(6.0f);
    c.direction = DirectionMode::Radial;
    c.speed = {60.0f, 340.0f};
    c.lifetime = {0.5f, 1.3f};
    c.startSize = {8.0f, 16.0f};
    c.drag = 2.8f;
    c.gravity = {0.0f, -20.0f};
    c.sizeOverLife = Curve{{0.0f, 0.6f}, {0.15f, 1.2f}, {1.0f, 2.0f}};
    c.colorOverLife = Gradient{{0.0f, rgba(1.0f, 0.95f, 0.7f)},
                               {0.2f, rgba(1.0f, 0.55f, 0.1f)},
                               {0.5f, rgba(0.45f, 0.18f, 0.08f, 0.7f)},
                               {1.0f, rgba(0.2f, 0.2f, 0.2f, 0.0f)}};
    c.blend = BlendMode::Additive;
    return c;
}

EmitterConfig sparks() {
    EmitterConfig c;
    c.name = "sparks";
    c.duration = 0.3;
    c.bursts = {{.time = 0.0, .minCount = 50, .maxCount = 70}};
    c.direction = DirectionMode::Cone;
    c.angle = kUp;
    c.spread = degrees(70.0f);
    c.speed = {220.0f, 520.0f};
    c.lifetime = {0.4f, 0.9f};
    c.startSize = {3.0f, 5.0f};
    c.gravity = {0.0f, 900.0f};
    c.drag = 0.8f;
    c.sizeOverLife = Curve{{0.0f, 1.0f}, {1.0f, 0.2f}};
    c.colorOverLife = Gradient{{0.0f, rgba(1.0f, 1.0f, 0.85f)},
                               {0.4f, rgba(1.0f, 0.75f, 0.25f)},
                               {1.0f, rgba(1.0f, 0.3f, 0.05f, 0.0f)}};
    c.blend = BlendMode::Additive;
    return c;
}

EmitterConfig smokePuff() {
    EmitterConfig c;
    c.name = "smoke puff";
    c.duration = 0.2;
    c.bursts = {{.time = 0.0, .minCount = 24, .maxCount = 32}};
    c.shape = SpawnShape::circle(14.0f);
    c.direction = DirectionMode::Radial;
    c.speed = {10.0f, 45.0f};
    c.lifetime = {1.6f, 2.6f};
    c.startSize = {18.0f, 30.0f};
    c.rotation = {0.0f, 2.0f * kPi};
    c.spin = {-0.8f, 0.8f};
    c.gravity = {0.0f, -35.0f};
    c.drag = 1.2f;
    c.sizeOverLife = Curve{{0.0f, 0.5f}, {0.3f, 1.0f}, {1.0f, 2.2f}};
    c.colorOverLife = Gradient{{0.0f, rgba(0.75f, 0.75f, 0.78f, 0.0f)},
                               {0.12f, rgba(0.7f, 0.7f, 0.74f, 0.55f)},
                               {1.0f, rgba(0.45f, 0.45f, 0.5f, 0.0f)}};
    return c;
}

EmitterConfig confetti() {
    EmitterConfig c;
    c.name = "confetti";
    c.duration = 0.8;
    c.bursts = {{.time = 0.0, .minCount = 35, .maxCount = 45, .cycles = 3, .interval = 0.22}};
    c.shape = SpawnShape::box(10.0f, 2.0f);
    c.direction = DirectionMode::Cone;
    c.angle = kUp;
    c.spread = degrees(55.0f);
    c.speed = {260.0f, 480.0f};
    c.lifetime = {2.0f, 3.2f};
    c.startSize = {6.0f, 9.0f};
    c.rotation = {0.0f, 2.0f * kPi};
    c.spin = {-9.0f, 9.0f};
    c.gravity = {0.0f, 320.0f};
    c.drag = 1.6f;
    c.colorOverLife = Gradient{{0.0f, rgba(1, 1, 1)}, {0.8f, rgba(1, 1, 1)}, {1.0f, rgba(1, 1, 1, 0)}};
    c.startTint = Gradient{{0.0f, rgba(0.95f, 0.25f, 0.35f)},
                           {0.25f, rgba(1.0f, 0.8f, 0.2f)},
                           {0.5f, rgba(0.3f, 0.85f, 0.45f)},
                           {0.75f, rgba(0.25f, 0.6f, 1.0f)},
                           {1.0f, rgba(0.75f, 0.35f, 0.95f)}};
    c.particleShape = ParticleShape::Square;
    return c;
}

EmitterConfig fountain() {
    EmitterConfig c;
    c.name = "fountain";
    c.duration = 2.0;
    c.looping = true;
    c.rate = 220.0f;
    c.shape = SpawnShape::box(4.0f, 0.0f);
    c.direction = DirectionMode::Cone;
    c.angle = kUp;
    c.spread = degrees(14.0f);
    c.speed = {380.0f, 440.0f};
    c.lifetime = {1.4f, 1.8f};
    c.startSize = {4.0f, 7.0f};
    c.gravity = {0.0f, 520.0f};
    c.sizeOverLife = Curve{{0.0f, 0.6f}, {0.5f, 1.0f}, {1.0f, 0.7f}};
    c.colorOverLife = Gradient{{0.0f, rgba(0.75f, 0.95f, 1.0f)},
                               {0.6f, rgba(0.3f, 0.6f, 1.0f, 0.8f)},
                               {1.0f, rgba(0.15f, 0.3f, 0.9f, 0.0f)}};
    c.blend = BlendMode::Additive;
    return c;
}

EmitterConfig fire() {
    EmitterConfig c;
    c.name = "fire";
    c.duration = 1.0;
    c.looping = true;
    c.rate = 140.0f;
    c.shape = SpawnShape::box(14.0f, 3.0f);
    c.direction = DirectionMode::Cone;
    c.angle = kUp;
    c.spread = degrees(25.0f);
    c.speed = {40.0f, 90.0f};
    c.lifetime = {0.6f, 1.1f};
    c.startSize = {16.0f, 26.0f};
    c.gravity = {0.0f, -160.0f};
    c.drag = 1.5f;
    c.sizeOverLife = Curve{{0.0f, 0.4f}, {0.2f, 1.0f}, {1.0f, 0.15f}};
    c.colorOverLife = Gradient{{0.0f, rgba(1.0f, 0.95f, 0.6f, 0.0f)},
                               {0.1f, rgba(1.0f, 0.85f, 0.35f, 0.9f)},
                               {0.5f, rgba(1.0f, 0.4f, 0.1f, 0.6f)},
                               {1.0f, rgba(0.5f, 0.1f, 0.05f, 0.0f)}};
    c.blend = BlendMode::Additive;
    return c;
}

std::vector<EmitterConfig> all() { return {explosion(), sparks(), smokePuff(), confetti(), fountain(), fire()}; }

} // namespace fx::presets
