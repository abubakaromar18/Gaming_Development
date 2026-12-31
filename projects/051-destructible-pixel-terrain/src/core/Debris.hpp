#pragma once

#include <cstdint>
#include <span>
#include <vector>

#include "core/Math.hpp"
#include "core/Rng.hpp"
#include "core/TerrainMask.hpp"

namespace terrain {

// One loose pixel of ground: thrown out of a crater, or part of an island that
// lost its support. It flies, then lands and becomes terrain again.
struct DebrisParticle {
    Vec2 pos;
    Vec2 vel;
    std::uint8_t shade = 0;  // colour variation for the renderer
};

struct DebrisParams {
    float gravity = 400.0f;
    float drag = 0.6f;       // fraction of velocity lost per second in flight
    int maxSlides = 6;       // diagonal moves a landing grain may make per step
    int maxClimb = 16;       // how far up a grain looks for room when its cell got filled
};

struct DebrisStepStats {
    int settled = 0;  // grains written back into the mask
    int lost = 0;     // grains that left the map
};

// Falling-sand style debris in a fixed-capacity pool.
//
// Grains move along their velocity one cell at a time, so they never skip
// through terrain. When one is blocked it loses its speed and then behaves
// like sand: it falls straight down if it can, slides diagonally down if that
// is open, and otherwise settles. A grain only settles on a solid pixel
// directly below it, so settled debris is always 4-connected to the ground
// it rests on and never creates new floating islands.
class DebrisSystem {
public:
    explicit DebrisSystem(std::size_t capacity);

    // Returns false (and counts the grain as dropped) when the pool is full.
    bool spawn(Vec2 pos, Vec2 vel, std::uint8_t shade);

    DebrisStepStats step(TerrainMask& mask, float dt, const DebrisParams& params, Rng& rng);

    std::span<const DebrisParticle> particles() const { return particles_; }
    std::size_t size() const { return particles_.size(); }
    std::size_t capacity() const { return capacity_; }
    std::uint64_t dropped() const { return dropped_; }
    void clear() { particles_.clear(); }

private:
    enum class Outcome { Flying, Settled, Lost };
    Outcome land(DebrisParticle& p, TerrainMask& mask, const DebrisParams& params, Rng& rng);

    std::size_t capacity_;
    std::vector<DebrisParticle> particles_;
    std::uint64_t dropped_ = 0;
};

} // namespace terrain
