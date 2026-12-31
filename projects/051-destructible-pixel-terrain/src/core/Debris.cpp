#include "core/Debris.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace terrain {

namespace {

constexpr int kMaxCellsPerStep = 512;

Vec2 cellCentre(Pixel c) { return {static_cast<float>(c.x) + 0.5f, static_cast<float>(c.y) + 0.5f}; }
Pixel cellOf(Vec2 p) { return {floorToInt(p.x), floorToInt(p.y)}; }

} // namespace

DebrisSystem::DebrisSystem(std::size_t capacity) : capacity_(capacity) {
    if (capacity == 0) throw std::invalid_argument("debris capacity must be > 0");
    particles_.reserve(capacity);
}

bool DebrisSystem::spawn(Vec2 pos, Vec2 vel, std::uint8_t shade) {
    if (particles_.size() >= capacity_) {
        ++dropped_;
        return false;
    }
    particles_.push_back({pos, vel, shade});
    return true;
}

DebrisSystem::Outcome DebrisSystem::land(DebrisParticle& p, TerrainMask& mask, const DebrisParams& params, Rng& rng) {
    Pixel c = cellOf(p.pos);
    for (int s = 0; s <= params.maxSlides; ++s) {
        if (c.y + 1 >= mask.height() || !mask.solid(c.x, c.y + 1)) {
            p.pos = cellCentre(c);  // nothing below: keep falling next step
            return Outcome::Flying;
        }
        const int first = rng.chance(0.5f) ? -1 : 1;
        bool slid = false;
        for (const int d : {first, -first}) {
            const int nx = c.x + d;
            if (nx < 0 || nx >= mask.width()) continue;
            if (!mask.solid(nx, c.y) && !mask.solid(nx, c.y + 1)) {
                c = {nx, c.y + 1};
                slid = true;
                break;
            }
        }
        if (!slid) {
            if (c.y < 0) return Outcome::Lost;  // piled above the top of the map
            mask.setSolid(c.x, c.y, true);
            return Outcome::Settled;
        }
    }
    p.pos = cellCentre(c);
    return Outcome::Flying;
}

DebrisStepStats DebrisSystem::step(TerrainMask& mask, float dt, const DebrisParams& params, Rng& rng) {
    DebrisStepStats stats;
    const float damping = std::max(0.0f, 1.0f - params.drag * dt);

    for (std::size_t i = 0; i < particles_.size();) {
        DebrisParticle& p = particles_[i];
        Outcome outcome = Outcome::Flying;
        Pixel c = cellOf(p.pos);

        // Another grain (or painted ground) may have filled this cell since
        // the last step: climb to the nearest free cell above.
        if (mask.solid(c.x, c.y)) {
            int k = 1;
            while (k <= params.maxClimb && mask.solid(c.x, c.y - k)) ++k;
            if (k > params.maxClimb) {
                outcome = Outcome::Lost;
            } else {
                c.y -= k;
                p.pos = cellCentre(c);
            }
        }

        if (outcome == Outcome::Flying) {
            p.vel.y += params.gravity * dt;
            p.vel *= damping;
            const Vec2 start = p.pos;
            const Vec2 move = p.vel * dt;
            const int n = std::clamp(static_cast<int>(std::ceil(std::max(std::abs(move.x), std::abs(move.y)))), 1,
                                     kMaxCellsPerStep);
            for (int k = 1; k <= n; ++k) {
                const Vec2 q = start + move * (static_cast<float>(k) / static_cast<float>(n));
                const Pixel qc = cellOf(q);
                if (qc.x < 0 || qc.x >= mask.width() || qc.y >= mask.height()) {
                    outcome = Outcome::Lost;
                    break;
                }
                if (!(qc == c) && mask.solid(qc.x, qc.y)) {
                    p.vel = {};
                    outcome = land(p, mask, params, rng);
                    break;
                }
                p.pos = q;
                c = qc;
            }
        }

        if (outcome == Outcome::Flying) {
            ++i;
            continue;
        }
        if (outcome == Outcome::Settled) ++stats.settled;
        if (outcome == Outcome::Lost) ++stats.lost;
        particles_[i] = particles_.back();  // swap-remove: order doesn't matter
        particles_.pop_back();
    }
    return stats;
}

} // namespace terrain
