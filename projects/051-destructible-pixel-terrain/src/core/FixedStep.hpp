#pragma once

#include <algorithm>
#include <stdexcept>

namespace terrain {

// Fixed-timestep accumulator. The platform layer measures frame time and asks
// how many simulation ticks to run; the simulation itself only ever sees the
// constant step, which keeps the physics (and replays) frame-rate independent.
// After a long stall it runs at most maxSteps and drops the backlog instead of
// spiralling into ever longer frames.
class FixedStepper {
public:
    FixedStepper(double step, int maxSteps) : step_(step), maxSteps_(maxSteps) {
        if (!(step > 0.0)) throw std::invalid_argument("FixedStepper step must be > 0");
        if (maxSteps < 1) throw std::invalid_argument("FixedStepper maxSteps must be >= 1");
    }

    // Adds frame time and returns the number of whole steps to simulate now.
    int advance(double frameSeconds) {
        accumulator_ += std::max(frameSeconds, 0.0);
        int steps = static_cast<int>(accumulator_ / step_);
        if (steps > maxSteps_) {
            steps = maxSteps_;
            accumulator_ = 0.0;
        } else {
            accumulator_ -= static_cast<double>(steps) * step_;
        }
        return steps;
    }

    double step() const { return step_; }
    // Fraction of a step left over, for render interpolation.
    double alpha() const { return accumulator_ / step_; }

private:
    double step_;
    int maxSteps_;
    double accumulator_ = 0.0;
};

} // namespace terrain
