#pragma once

#include "core/Rng.hpp"

#include <cstddef>
#include <cstdint>
#include <vector>

namespace dbg {

// A deliberately simple world for the debug tools to poke at: balls falling
// under gravity and bouncing off the walls. Every tunable lives in SimParams
// so the console can drive it through cvars.
struct Ball {
    float x = 0.0f;
    float y = 0.0f;
    float vx = 0.0f;
    float vy = 0.0f;
    float radius = 8.0f;
    std::uint8_t paletteIndex = 0;
};

struct SimParams {
    float gravity = 600.0f;    // px/s^2, positive is down
    float restitution = 0.85f; // fraction of speed kept on each wall bounce
};

class BallSim {
public:
    static constexpr std::uint8_t kPaletteSize = 6;

    // Throws std::invalid_argument unless both dimensions are positive.
    BallSim(float width, float height);

    // Adds up to `count` balls with random position, velocity and size,
    // without exceeding `maxBalls`. Returns how many were added.
    std::size_t spawn(std::size_t count, std::size_t maxBalls, Rng& rng);
    void clear() { balls_.clear(); }

    // Semi-implicit Euler integration plus wall bounces.
    void step(float dt, const SimParams& params);

    const std::vector<Ball>& balls() const { return balls_; }
    float width() const { return width_; }
    float height() const { return height_; }
    double kineticEnergy() const; // sum of v^2/2 (unit mass), a watchable number

private:
    float width_;
    float height_;
    std::vector<Ball> balls_;
};

} // namespace dbg
