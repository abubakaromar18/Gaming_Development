#pragma once

#include <algorithm>
#include <array>
#include <cstdint>

#include "core/EmitterConfig.hpp"
#include "core/Rng.hpp"

namespace fx {

// Per-instance emission clock for one playing effect. It knows *when*
// particles are born; it does not know what a particle is. For every spawn it
// calls `onSpawn(offset)`, where `offset` in [0, dt) is how far into this
// step the particle was born. The caller uses that to pre-age the particle
// and interpolate the emitter's position, which is what keeps a stream of
// particles evenly spaced at any frame rate.
class EmitterState {
public:
    bool finished() const { return finished_; }
    double elapsed() const { return elapsed_; }
    std::uint32_t loopsCompleted() const { return loops_; }

    // Stop emitting; already-spawned particles are unaffected.
    void stop() { finished_ = true; }

    template <class OnSpawn>
    void advance(const EmitterConfig& cfg, double dt, Rng& rng, OnSpawn&& onSpawn) {
        double consumed = 0.0;
        // The step is split at cycle boundaries so a looping emitter re-arms
        // its bursts correctly even when one dt spans several cycles.
        while (consumed < dt && !finished_) {
            const double remaining = dt - consumed;
            const double toEnd = cfg.duration - elapsed_;
            const bool reachesEnd = toEnd <= remaining;
            const double segLen = reachesEnd ? toEnd : remaining;
            const double segStart = elapsed_;
            const double segEnd = reachesEnd ? cfg.duration : elapsed_ + segLen;

            // Bursts: fire every scheduled cycle whose time falls in [segStart, segEnd).
            for (std::size_t k = 0; k < cfg.bursts.size(); ++k) {
                const Burst& b = cfg.bursts[k];
                while (fired_[k] < b.cycles) {
                    const double at = b.time + static_cast<double>(fired_[k]) * b.interval;
                    if (at >= segEnd) break;
                    const std::uint32_t n = rng.uniformInt(b.minCount, b.maxCount);
                    const double offset = consumed + std::max(0.0, at - segStart);
                    for (std::uint32_t i = 0; i < n; ++i) onSpawn(offset);
                    ++fired_[k];
                }
            }

            // Continuous rate: rateClock_ is the time until the next birth,
            // carried across steps, so the fractional remainder is never lost
            // (rate * dt is rarely a whole number).
            if (cfg.rate > 0.0f) {
                const double period = 1.0 / static_cast<double>(cfg.rate);
                while (rateClock_ < segLen) {
                    onSpawn(consumed + rateClock_);
                    rateClock_ += period;
                }
                rateClock_ -= segLen;
            }

            consumed += segLen;
            elapsed_ = segEnd;
            if (reachesEnd) {
                if (cfg.looping) {
                    elapsed_ = 0.0;
                    fired_.fill(0);
                    ++loops_;
                } else {
                    finished_ = true;
                }
            }
        }
    }

private:
    double elapsed_ = 0.0;
    double rateClock_ = 0.0;
    std::array<std::uint32_t, EmitterConfig::kMaxBursts> fired_{};
    std::uint32_t loops_ = 0;
    bool finished_ = false;
};

} // namespace fx
