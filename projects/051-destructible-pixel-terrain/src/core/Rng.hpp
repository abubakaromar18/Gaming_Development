#pragma once

#include <cstdint>

namespace terrain {

// SplitMix64: tiny, fast and fully deterministic for a given seed. Nothing in
// the core reads a global RNG; generation, debris and wind all draw from an
// Rng the caller owns, so the same seed and the same inputs replay exactly.
class Rng {
public:
    explicit Rng(std::uint64_t seed) : state_(seed) {}

    std::uint64_t nextU64() {
        std::uint64_t z = (state_ += 0x9E3779B97F4A7C15ULL);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        return z ^ (z >> 31);
    }

    // Uniform float in [0, 1) from the top 24 bits (a float's mantissa).
    float nextFloat() { return static_cast<float>(nextU64() >> 40) * 0x1.0p-24f; }

    float uniform(float lo, float hi) { return lo + (hi - lo) * nextFloat(); }

    // Uniform integer in [lo, hi], inclusive. Requires lo <= hi.
    int uniformInt(int lo, int hi) {
        const auto span = static_cast<std::uint64_t>(static_cast<std::int64_t>(hi) - lo + 1);
        return lo + static_cast<int>(nextU64() % span);
    }

    bool chance(float p) { return nextFloat() < p; }

    std::uint64_t state() const { return state_; }

private:
    std::uint64_t state_;
};

// Stateless hash of a cell, used where a value must depend only on position
// (per-pixel colour noise) and never on call order.
inline std::uint64_t hashCell(int x, int y, std::uint64_t seed) {
    std::uint64_t z = seed ^ (static_cast<std::uint64_t>(static_cast<std::uint32_t>(x)) << 32) ^
                      static_cast<std::uint32_t>(y);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
}

} // namespace terrain
