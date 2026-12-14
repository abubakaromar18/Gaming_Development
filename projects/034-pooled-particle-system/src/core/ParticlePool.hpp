#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <type_traits>
#include <vector>

#include "core/Math.hpp"

namespace fx {

// Everything needed to bring one particle to life.
struct ParticleInit {
    Vec2 position{};
    Vec2 velocity{};
    float age = 0.0f;
    float lifetime = 1.0f;
    float rotation = 0.0f;
    float spin = 0.0f;
    float startSize = 1.0f;
    Color4 tint{};
    std::uint16_t style = 0;
};

// Views over the live range [0, size) of every column. `Const` selects
// read-only spans for the renderer and read-write spans for the simulation.
template <bool Const>
struct BasicParticleColumns {
    template <class T>
    using Col = std::span<std::conditional_t<Const, const T, T>>;

    Col<float> x, y, vx, vy;
    Col<float> age, lifetime;
    Col<float> rotation, spin;
    Col<float> startSize, size;  // size = startSize * sizeOverLife(t)
    Col<Color4> tint, color;     // color = colorOverLife(t) * tint
    Col<std::uint16_t> style;
};

using ParticleColumns = BasicParticleColumns<false>;
using ConstParticleColumns = BasicParticleColumns<true>;

// Fixed-capacity particle pool in structure-of-arrays layout.
//
// * All storage is allocated once in the constructor; spawn/kill never touch
//   the heap.
// * Live particles are always packed into [0, size). Killing swaps the last
//   live particle into the hole ("swap and pop"), so iteration never skips
//   dead slots and needs no per-particle "alive" flag.
// * Each attribute lives in its own contiguous array, so the integrator
//   streams through x/vx/... with no unused bytes in the cache lines, and the
//   loops are easy for the compiler to vectorize.
class ParticlePool {
public:
    explicit ParticlePool(std::size_t capacity);

    ParticlePool(const ParticlePool&) = delete;
    ParticlePool& operator=(const ParticlePool&) = delete;
    ParticlePool(ParticlePool&&) noexcept = default;
    ParticlePool& operator=(ParticlePool&&) noexcept = default;

    // Returns false (and counts a drop) when the pool is full. Dropping new
    // particles is the cheapest overflow policy, and for cosmetic effects it
    // is usually invisible: the screen is already full of particles.
    bool spawn(const ParticleInit& init);

    // Removes the particle at `index` by moving the last live particle into
    // its place. Requires index < size().
    void kill(std::size_t index);

    void clear() { size_ = 0; }
    void resetStats();

    std::size_t size() const { return size_; }
    std::size_t capacity() const { return capacity_; }
    bool empty() const { return size_ == 0; }
    bool full() const { return size_ == capacity_; }
    std::size_t highWater() const { return highWater_; }
    std::uint64_t dropped() const { return dropped_; }

    ParticleColumns columns();
    ConstParticleColumns columns() const;

private:
    template <class F>
    void forEachColumn(F&& f) {
        f(x_); f(y_); f(vx_); f(vy_);
        f(age_); f(lifetime_); f(rotation_); f(spin_);
        f(startSize_); f(currentSize_); f(tint_); f(color_); f(style_);
    }

    std::size_t capacity_;
    std::size_t size_ = 0;
    std::size_t highWater_ = 0;
    std::uint64_t dropped_ = 0;

    std::vector<float> x_, y_, vx_, vy_;
    std::vector<float> age_, lifetime_, rotation_, spin_;
    std::vector<float> startSize_, currentSize_;
    std::vector<Color4> tint_, color_;
    std::vector<std::uint16_t> style_;
};

} // namespace fx
