#pragma once

#include <cstddef>
#include <cstdint>
#include <limits>
#include <vector>

#include "core/Curve.hpp"
#include "core/Emitter.hpp"
#include "core/EmitterConfig.hpp"
#include "core/Math.hpp"
#include "core/ParticlePool.hpp"
#include "core/Rng.hpp"

namespace fx {

// Index of a registered effect definition. A distinct type so it can't be
// mixed up with a particle index or an emitter handle.
enum class StyleId : std::uint16_t {};

// Generational handle to a playing emitter. Emitter slots are recycled, so
// the generation makes a handle to a finished emitter go stale instead of
// silently steering whichever effect reused its slot.
struct EmitterHandle {
    static constexpr std::uint32_t kInvalidIndex = std::numeric_limits<std::uint32_t>::max();

    std::uint32_t index = kInvalidIndex;
    std::uint32_t generation = 0;

    bool valid() const { return index != kInvalidIndex; }
};

struct ParticleStats {
    std::size_t alive = 0;
    std::size_t capacity = 0;
    std::size_t highWater = 0;
    std::uint64_t dropped = 0;           // spawns refused because the pool was full
    std::uint64_t spawned = 0;           // particles that made it into the pool
    std::size_t activeEmitters = 0;
    std::uint64_t emittersRejected = 0;  // play() calls refused because no slot was free
};

// Owns the particle pool, the effect definitions, and a fixed set of emitter
// slots. One update() integrates live particles, runs every emitter's clock,
// spawns the new particles, and evaluates the over-lifetime curves so the
// renderer only has to read finished size and color values.
class ParticleSystem {
public:
    static constexpr std::size_t kMaxStyles = 64;

    explicit ParticleSystem(std::size_t particleCapacity, std::size_t maxEmitters = 64);

    // Validates and registers an effect definition, baking its curves into
    // lookup tables. Call during setup: this is the only method that allocates.
    StyleId addStyle(const EmitterConfig& config);

    const EmitterConfig& style(StyleId id) const;
    std::size_t styleCount() const { return styles_.size(); }

    // Starts an emitter. Returns an invalid handle when every slot is busy.
    // Non-looping effects release their slot automatically when they finish.
    EmitterHandle play(StyleId id, Vec2 position);

    // Moves an emitter. Particles born during the next step are spread along
    // the path from the old position to this one.
    bool moveTo(EmitterHandle handle, Vec2 position);
    // Stops an emitter and frees its slot; its particles live on.
    bool stop(EmitterHandle handle);
    bool isPlaying(EmitterHandle handle) const;

    // Advances the simulation by dt seconds. dt must be finite and >= 0.
    void update(double dt, Rng& rng);

    // Kills every particle and emitter (styles stay registered).
    void clear();

    const ParticlePool& pool() const { return pool_; }
    ParticleStats stats() const;

    // FNV-1a over every live particle's state: equal hashes mean identical
    // simulations, which is how the determinism tests compare runs.
    std::uint64_t stateHash() const;

private:
    struct Style {
        EmitterConfig config;
        BakedTrack<float> size;
        BakedTrack<Color4> color;
        float dragFactor = 1.0f;  // exp(-drag * dt) for the current step
    };

    struct EmitterSlot {
        EmitterState state;
        StyleId style{};
        Vec2 position{};
        Vec2 previousPosition{};
        std::uint32_t generation = 0;
        bool active = false;
    };

    EmitterSlot* resolve(EmitterHandle handle);
    const EmitterSlot* resolve(EmitterHandle handle) const;
    void release(std::uint32_t index);

    void simulate(float dt);
    void emit(double dt, Rng& rng);
    void spawnParticle(const Style& style, StyleId id, Vec2 origin, float preAge, Rng& rng);
    void evaluateCurves();

    ParticlePool pool_;
    std::vector<Style> styles_;
    std::vector<EmitterSlot> emitters_;
    std::vector<std::uint32_t> freeEmitters_;
    std::uint64_t spawned_ = 0;
    std::uint64_t emittersRejected_ = 0;
};

} // namespace fx
