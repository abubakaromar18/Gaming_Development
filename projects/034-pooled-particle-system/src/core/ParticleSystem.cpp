#include "core/ParticleSystem.hpp"

#include <bit>
#include <cmath>
#include <stdexcept>

namespace fx {

ParticleSystem::ParticleSystem(std::size_t particleCapacity, std::size_t maxEmitters)
    : pool_(particleCapacity), emitters_(maxEmitters) {
    if (maxEmitters == 0) throw std::invalid_argument("maxEmitters must be positive");
    if (maxEmitters >= EmitterHandle::kInvalidIndex) throw std::invalid_argument("maxEmitters is too large");
    styles_.reserve(kMaxStyles);
    freeEmitters_.reserve(maxEmitters);
    // Push in reverse so slot 0 is handed out first (the free list is a stack).
    for (std::size_t i = maxEmitters; i-- > 0;) freeEmitters_.push_back(static_cast<std::uint32_t>(i));
}

StyleId ParticleSystem::addStyle(const EmitterConfig& config) {
    config.validate();
    if (styles_.size() >= kMaxStyles) throw std::length_error("too many particle styles (max 64)");
    styles_.push_back(Style{config, BakedTrack<float>(config.sizeOverLife),
                            BakedTrack<Color4>(config.colorOverLife), 1.0f});
    return static_cast<StyleId>(styles_.size() - 1);
}

const EmitterConfig& ParticleSystem::style(StyleId id) const {
    const auto i = static_cast<std::size_t>(id);
    if (i >= styles_.size()) throw std::out_of_range("unknown particle style");
    return styles_[i].config;
}

EmitterHandle ParticleSystem::play(StyleId id, Vec2 position) {
    if (static_cast<std::size_t>(id) >= styles_.size()) throw std::out_of_range("unknown particle style");
    if (freeEmitters_.empty()) {
        ++emittersRejected_;
        return {};
    }
    const std::uint32_t index = freeEmitters_.back();
    freeEmitters_.pop_back();
    EmitterSlot& slot = emitters_[index];
    slot.state = EmitterState{};
    slot.style = id;
    slot.position = position;
    slot.previousPosition = position;
    slot.active = true;
    return {index, slot.generation};
}

ParticleSystem::EmitterSlot* ParticleSystem::resolve(EmitterHandle handle) {
    if (handle.index >= emitters_.size()) return nullptr;
    EmitterSlot& slot = emitters_[handle.index];
    return (slot.active && slot.generation == handle.generation) ? &slot : nullptr;
}

const ParticleSystem::EmitterSlot* ParticleSystem::resolve(EmitterHandle handle) const {
    return const_cast<ParticleSystem*>(this)->resolve(handle);
}

bool ParticleSystem::moveTo(EmitterHandle handle, Vec2 position) {
    EmitterSlot* slot = resolve(handle);
    if (slot == nullptr) return false;
    slot->position = position;
    return true;
}

bool ParticleSystem::stop(EmitterHandle handle) {
    if (resolve(handle) == nullptr) return false;
    release(handle.index);
    return true;
}

bool ParticleSystem::isPlaying(EmitterHandle handle) const { return resolve(handle) != nullptr; }

void ParticleSystem::release(std::uint32_t index) {
    EmitterSlot& slot = emitters_[index];
    slot.active = false;
    ++slot.generation;
    freeEmitters_.push_back(index);
}

void ParticleSystem::update(double dt, Rng& rng) {
    if (!std::isfinite(dt) || dt < 0.0) throw std::invalid_argument("dt must be finite and non-negative");
    const auto fdt = static_cast<float>(dt);
    // Exponential drag factor is per style, not per particle: one exp() per
    // effect per step instead of one per particle.
    for (Style& s : styles_) s.dragFactor = std::exp(-s.config.drag * fdt);

    // Order matters: integrate the particles that already existed, *then*
    // spawn new ones (already pre-aged to the end of the step), so nothing
    // is integrated twice.
    simulate(fdt);
    emit(dt, rng);
    evaluateCurves();
}

void ParticleSystem::simulate(float dt) {
    ParticleColumns p = pool_.columns();
    std::size_t i = 0;
    std::size_t n = pool_.size();
    while (i < n) {
        const float age = p.age[i] + dt;
        if (age >= p.lifetime[i]) {
            // Swap-and-pop moves the last (not yet visited) particle into
            // slot i, so i is not advanced.
            pool_.kill(i);
            --n;
            continue;
        }
        const Style& s = styles_[p.style[i]];
        // Semi-implicit Euler: update velocity first, then move with the new
        // velocity. Cheap and stable enough for cosmetic particles.
        p.vx[i] = (p.vx[i] + s.config.gravity.x * dt) * s.dragFactor;
        p.vy[i] = (p.vy[i] + s.config.gravity.y * dt) * s.dragFactor;
        p.x[i] += p.vx[i] * dt;
        p.y[i] += p.vy[i] * dt;
        p.rotation[i] += p.spin[i] * dt;
        p.age[i] = age;
        ++i;
    }
}

void ParticleSystem::emit(double dt, Rng& rng) {
    for (std::uint32_t index = 0; index < emitters_.size(); ++index) {
        EmitterSlot& slot = emitters_[index];
        if (!slot.active) continue;
        const Style& style = styles_[static_cast<std::size_t>(slot.style)];

        slot.state.advance(style.config, dt, rng, [&](double offset) {
            // Born `offset` seconds into the step: it starts where the
            // emitter was at that moment and has already lived for the rest
            // of the step. Without this, a fast-moving emitter leaves clumps
            // at each frame's position instead of a continuous trail.
            const float t = dt > 0.0 ? static_cast<float>(offset / dt) : 1.0f;
            const Vec2 origin = lerp(slot.previousPosition, slot.position, t);
            spawnParticle(style, slot.style, origin, static_cast<float>(dt - offset), rng);
        });
        slot.previousPosition = slot.position;
        if (slot.state.finished()) release(index);
    }
}

void ParticleSystem::spawnParticle(const Style& style, StyleId id, Vec2 origin, float preAge, Rng& rng) {
    const EmitterConfig& c = style.config;

    // Every random draw happens in a fixed order regardless of whether the
    // particle survives, so the RNG stream (and therefore every later
    // particle) doesn't depend on pool occupancy.
    const Vec2 offset = c.shape.sample(rng);
    float heading = 0.0f;
    if (c.direction == DirectionMode::Radial) {
        const bool atCenter = offset.x == 0.0f && offset.y == 0.0f;
        const float randomHeading = rng.uniform(0.0f, 2.0f * kPi);
        heading = atCenter ? randomHeading : std::atan2(offset.y, offset.x);
    } else {
        heading = c.angle + rng.uniform(-0.5f, 0.5f) * c.spread;
    }
    const float speed = c.speed.sample(rng);
    const float lifetime = c.lifetime.sample(rng);
    const float startSize = c.startSize.sample(rng);
    const float rotation = c.rotation.sample(rng);
    const float spin = c.spin.sample(rng);
    const Color4 tint = c.startTint ? c.startTint->evaluate(rng.nextFloat()) : Color4{};

    if (preAge >= lifetime) return;  // born and died within the same step

    Vec2 velocity{std::cos(heading) * speed, std::sin(heading) * speed};
    Vec2 position = origin + offset;
    if (preAge > 0.0f) {
        velocity = (velocity + c.gravity * preAge) * std::exp(-c.drag * preAge);
        position = position + velocity * preAge;
    }

    ParticleInit init;
    init.position = position;
    init.velocity = velocity;
    init.age = preAge;
    init.lifetime = lifetime;
    init.rotation = rotation + spin * preAge;
    init.spin = spin;
    init.startSize = startSize;
    init.tint = tint;
    init.style = static_cast<std::uint16_t>(id);
    if (pool_.spawn(init)) ++spawned_;
}

void ParticleSystem::evaluateCurves() {
    ParticleColumns p = pool_.columns();
    for (std::size_t i = 0; i < pool_.size(); ++i) {
        const Style& s = styles_[p.style[i]];
        const float t = p.age[i] / p.lifetime[i];
        p.size[i] = p.startSize[i] * s.size.sample(t);
        p.color[i] = s.color.sample(t) * p.tint[i];
    }
}

void ParticleSystem::clear() {
    pool_.clear();
    for (std::uint32_t i = 0; i < emitters_.size(); ++i)
        if (emitters_[i].active) release(i);
}

ParticleStats ParticleSystem::stats() const {
    ParticleStats s;
    s.alive = pool_.size();
    s.capacity = pool_.capacity();
    s.highWater = pool_.highWater();
    s.dropped = pool_.dropped();
    s.spawned = spawned_;
    s.activeEmitters = emitters_.size() - freeEmitters_.size();
    s.emittersRejected = emittersRejected_;
    return s;
}

std::uint64_t ParticleSystem::stateHash() const {
    std::uint64_t h = 0xcbf29ce484222325ULL;
    auto mix = [&h](std::uint32_t v) {
        for (int k = 0; k < 4; ++k) {
            h ^= (v >> (8 * k)) & 0xFFu;
            h *= 0x100000001b3ULL;
        }
    };
    const ConstParticleColumns p = pool_.columns();
    mix(static_cast<std::uint32_t>(pool_.size()));
    for (std::size_t i = 0; i < pool_.size(); ++i) {
        mix(std::bit_cast<std::uint32_t>(p.x[i]));
        mix(std::bit_cast<std::uint32_t>(p.y[i]));
        mix(std::bit_cast<std::uint32_t>(p.vx[i]));
        mix(std::bit_cast<std::uint32_t>(p.vy[i]));
        mix(std::bit_cast<std::uint32_t>(p.age[i]));
        mix(p.style[i]);
    }
    return h;
}

} // namespace fx
