#pragma once

#include <cstdint>

namespace fx {

// SplitMix64: tiny, fast, and fully deterministic for a given seed. The
// particle system never touches a global RNG; the caller passes one in, so a
// test (or a replay) that feeds the same seed and the same dt sequence gets
// bit-identical particles.
class Rng {
public:
    explicit Rng(std::uint64_t seed) : state_(seed) {}

    std::uint64_t nextU64() {
        std::uint64_t z = (state_ += 0x9E3779B97F4A7C15ULL);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        return z ^ (z >> 31);
    }

    // Uniform float in [0, 1) built from the top 24 bits (a float's mantissa).
    float nextFloat() { return static_cast<float>(nextU64() >> 40) * 0x1.0p-24f; }

    float uniform(float lo, float hi) { return lo + (hi - lo) * nextFloat(); }

    // Uniform integer in [lo, hi], inclusive. Requires lo <= hi.
    std::uint32_t uniformInt(std::uint32_t lo, std::uint32_t hi) {
        const std::uint64_t span = static_cast<std::uint64_t>(hi) - lo + 1;
        return lo + static_cast<std::uint32_t>(nextU64() % span);
    }

private:
    std::uint64_t state_;
};

} // namespace fx
