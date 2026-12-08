#include "core/BallSim.hpp"

#include <algorithm>
#include <stdexcept>

namespace dbg {

BallSim::BallSim(float width, float height) : width_(width), height_(height) {
    if (!(width > 0.0f) || !(height > 0.0f)) {
        throw std::invalid_argument("simulation bounds must be positive");
    }
}

std::size_t BallSim::spawn(std::size_t count, std::size_t maxBalls, Rng& rng) {
    const std::size_t room = maxBalls > balls_.size() ? maxBalls - balls_.size() : 0;
    const std::size_t n = std::min(count, room);
    for (std::size_t i = 0; i < n; ++i) {
        Ball b;
        b.radius = static_cast<float>(rng.uniform(4.0, 14.0));
        b.x = static_cast<float>(rng.uniform(b.radius, width_ - b.radius));
        b.y = static_cast<float>(rng.uniform(b.radius, height_ * 0.5));
        b.vx = static_cast<float>(rng.uniform(-300.0, 300.0));
        b.vy = static_cast<float>(rng.uniform(-200.0, 100.0));
        b.paletteIndex = static_cast<std::uint8_t>(rng.below(kPaletteSize));
        balls_.push_back(b);
    }
    return n;
}

void BallSim::step(float dt, const SimParams& params) {
    for (Ball& b : balls_) {
        b.vy += params.gravity * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // Reflect off each wall, push the ball back inside, and lose energy.
        if (b.x < b.radius) {
            b.x = b.radius;
            b.vx = -b.vx * params.restitution;
        } else if (b.x > width_ - b.radius) {
            b.x = width_ - b.radius;
            b.vx = -b.vx * params.restitution;
        }
        if (b.y < b.radius) {
            b.y = b.radius;
            b.vy = -b.vy * params.restitution;
        } else if (b.y > height_ - b.radius) {
            b.y = height_ - b.radius;
            b.vy = -b.vy * params.restitution;
        }
    }
}

double BallSim::kineticEnergy() const {
    double e = 0.0;
    for (const Ball& b : balls_) {
        e += 0.5 * (static_cast<double>(b.vx) * b.vx + static_cast<double>(b.vy) * b.vy);
    }
    return e;
}

} // namespace dbg
