#pragma once

#include <cstdint>

namespace dbg {

// SplitMix64: tiny, fast, and fully deterministic for a given seed. The
// simulation never touches a global RNG, so `reseed 42` in the console (or a
// test) reproduces the exact same scene every time.
class Rng {
public:
    explicit Rng(std::uint64_t seed) : state_(seed) {}

    void reseed(std::uint64_t seed) { state_ = seed; }

    std::uint64_t nextU64() {
        std::uint64_t z = (state_ += 0x9E3779B97F4A7C15ULL);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        return z ^ (z >> 31);
    }

    // Uniform double in [0, 1) built from the top 53 bits.
    double nextUnit() { return static_cast<double>(nextU64() >> 11) * 0x1.0p-53; }

    double uniform(double lo, double hi) { return lo + (hi - lo) * nextUnit(); }

    // Uniform integer in [0, bound). `bound` must be > 0.
    std::uint32_t below(std::uint32_t bound) {
        return static_cast<std::uint32_t>(nextU64() % bound);
    }

private:
    std::uint64_t state_;
};

} // namespace dbg
