#include "core/EmitterConfig.hpp"

#include <cmath>
#include <stdexcept>

namespace fx {

Vec2 SpawnShape::sample(Rng& rng) const {
    switch (kind) {
    case ShapeKind::Point:
        return {};
    case ShapeKind::Circle: {
        // sqrt() on the radius makes the distribution uniform over the disc's
        // area; a plain uniform radius would clump particles at the center.
        const float r = radius * std::sqrt(rng.nextFloat());
        const float a = rng.uniform(0.0f, 2.0f * kPi);
        return {r * std::cos(a), r * std::sin(a)};
    }
    case ShapeKind::Box:
        return {rng.uniform(-halfExtents.x, halfExtents.x), rng.uniform(-halfExtents.y, halfExtents.y)};
    }
    return {};
}

namespace {

void require(bool ok, const std::string& effect, const char* message) {
    if (!ok) throw std::invalid_argument("effect '" + effect + "': " + message);
}

bool validRange(Range r) { return std::isfinite(r.min) && std::isfinite(r.max) && r.min <= r.max; }

} // namespace

void EmitterConfig::validate() const {
    require(std::isfinite(duration) && duration > 0.0, name, "duration must be positive");
    require(std::isfinite(rate) && rate >= 0.0f, name, "rate must be non-negative");
    require(rate > 0.0f || !bursts.empty(), name, "emits nothing: set a rate or add a burst");
    require(bursts.size() <= kMaxBursts, name, "too many bursts (max 8)");

    for (const Burst& b : bursts) {
        require(b.minCount <= b.maxCount, name, "burst minCount exceeds maxCount");
        require(b.cycles >= 1, name, "burst cycles must be at least 1");
        require(b.time >= 0.0 && b.interval >= 0.0, name, "burst time and interval must be non-negative");
        require(b.cycles == 1 || b.interval > 0.0, name, "repeating burst needs a positive interval");
        const double last = b.time + static_cast<double>(b.cycles - 1) * b.interval;
        require(last < duration, name, "burst fires at or after the end of the duration");
    }

    require(validRange(speed), name, "speed range is invalid");
    require(validRange(lifetime) && lifetime.min > 0.0f, name, "lifetime must be a positive range");
    require(validRange(startSize) && startSize.min >= 0.0f, name, "startSize must be a non-negative range");
    require(validRange(rotation), name, "rotation range is invalid");
    require(validRange(spin), name, "spin range is invalid");
    require(std::isfinite(angle) && std::isfinite(spread) && spread >= 0.0f, name, "angle/spread are invalid");
    require(std::isfinite(gravity.x) && std::isfinite(gravity.y), name, "gravity must be finite");
    require(std::isfinite(drag) && drag >= 0.0f, name, "drag must be non-negative");
    require(shape.radius >= 0.0f && shape.halfExtents.x >= 0.0f && shape.halfExtents.y >= 0.0f, name,
            "spawn shape extents must be non-negative");
}

} // namespace fx
