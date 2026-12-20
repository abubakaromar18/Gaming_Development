#pragma once

#include <cstdint>

namespace sb {

// SplitMix64: small, fast and fully deterministic for a given seed. The demo
// scene owns one seeded instance, so the same seed and the same dt sequence
// always produce the same sprites (and the same vertex buffer).
class Rng {
public:
    explicit Rng(std::uint64_t seed) : state_(seed) {}

    std::uint64_t next() {
        std::uint64_t z = (state_ += 0x9E3779B97F4A7C15ULL);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        return z ^ (z >> 31);
    }

    // Uniform in [0, 1), from the top 24 bits (a float's mantissa width).
    float uniform() { return static_cast<float>(next() >> 40) * 0x1.0p-24f; }

    float range(float lo, float hi) { return lo + (hi - lo) * uniform(); }

    // Uniform integer in [0, n). Requires n > 0.
    std::uint32_t below(std::uint32_t n) { return static_cast<std::uint32_t>(next() % n); }

private:
    std::uint64_t state_;
};

} // namespace sb
