#include "core/World.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <stdexcept>

#include "core/Collision.hpp"

namespace terrain {

namespace {

constexpr std::size_t kMaxQueuedEvents = 4096;
constexpr float kMaxAim = 1.45f;           // just short of straight up / down
constexpr float kMapMargin = 64.0f;        // projectiles this far off the sides are gone

WorldConfig validated(WorldConfig config) {
    config.validate();
    return config;
}

Vec2 pixelCentre(Pixel p) { return {static_cast<float>(p.x) + 0.5f, static_cast<float>(p.y) + 0.5f}; }

} // namespace

World::World(TerrainMask terrain, WorldConfig config, std::uint64_t seed)
    : config_(validated(std::move(config))),
      terrain_(std::move(terrain)),
      rng_(seed),
      debris_(config_.debrisCapacity) {}

int World::addWorm(float x) {
    Worm worm;
    worm.health = config_.wormHealth;
    worm.body.radius = config_.wormRadius;
    worm.body.pos = {x, config_.wormRadius};
    // Scan down the column for the first resting spot.
    for (int y = 0; y < terrain_.height(); ++y) {
        const Vec2 p{x, static_cast<float>(y)};
        if (!circleOverlaps(terrain_, p, worm.body.radius) &&
            circleOverlaps(terrain_, p + Vec2{0.0f, 1.0f}, worm.body.radius)) {
            worm.body.pos = p;
            worm.body.grounded = true;
            break;
        }
    }
    worms_.push_back(worm);
    return static_cast<int>(worms_.size()) - 1;
}

void World::setWind(float wind) { wind_ = std::clamp(wind, -config_.maxWind, config_.maxWind); }

void World::randomizeWind() { wind_ = rng_.uniform(-config_.maxWind, config_.maxWind); }

Vec2 World::aimDirection(int index) const {
    const Worm& w = worms_.at(static_cast<std::size_t>(index));
    return {static_cast<float>(w.facing) * std::cos(w.aim), -std::sin(w.aim)};
}

void World::step(float dt, const PlayerInput& input) {
    if (!std::isfinite(dt) || dt < 0.0f) throw std::invalid_argument("World::step dt must be finite and >= 0");
    if (dt == 0.0f) return;

    cooldown_ = std::max(0.0f, cooldown_ - dt);
    updatePlayerControls(dt, input);

    updateProjectiles(dt);
    debris_.step(terrain_, dt, config_.debris, rng_);

    // Worms move last, so ground that debris settled into this step is
    // resolved (they climb out) before anyone looks at the result.
    const float seaLevel = static_cast<float>(terrain_.height());
    for (std::size_t i = 0; i < worms_.size(); ++i) {
        if (worms_[i].drowned) continue;
        const bool player = i == 0 && worms_[i].alive;
        updateWorm(static_cast<int>(i), dt, player ? input.move : 0, player && input.jump);

        Worm& w = worms_[i];
        if (w.body.pos.y - w.body.radius > seaLevel) {
            w.drowned = true;
            emit({EventType::WormDrowned, w.body.pos, w.body.pos, 0.0f, static_cast<int>(i)});
            if (w.alive) {
                w.alive = false;
                w.health = 0.0f;
                emit({EventType::WormDied, w.body.pos, w.body.pos, 0.0f, static_cast<int>(i)});
            }
        }
    }

    time_ += static_cast<double>(dt);
}

void World::updatePlayerControls(float dt, const PlayerInput& input) {
    const bool pressed = input.fire && !prevFire_;
    const bool released = !input.fire && prevFire_;
    prevFire_ = input.fire;
    if (worms_.empty() || !worms_[0].alive) {
        charging_ = false;
        charge_ = 0.0f;
        return;
    }
    Worm& player = worms_[0];

    if (input.selectWeapon >= 0 && input.selectWeapon < kWeaponCount && !charging_) {
        weapon_ = static_cast<Weapon>(input.selectWeapon);
    }
    player.aim = std::clamp(player.aim + static_cast<float>(std::clamp(input.aim, -1, 1)) * config_.aimSpeed * dt,
                            -kMaxAim, kMaxAim);

    const WeaponSpec& spec = config_.weapon(weapon_);
    if (!spec.charged) {
        if (pressed && cooldown_ <= 0.0f) fire(player, 0);
        return;
    }
    if (pressed && cooldown_ <= 0.0f) {
        charging_ = true;
        charge_ = 0.0f;
    }
    if (charging_) {
        charge_ = std::min(1.0f, charge_ + config_.chargeRate * dt);
        if (released || charge_ >= 1.0f) {
            fire(player, 0);
            charging_ = false;
            charge_ = 0.0f;
        }
    }
}

void World::fire(Worm& shooter, int shooterIndex) {
    const WeaponSpec& spec = config_.weapon(weapon_);
    const Vec2 dir = aimDirection(shooterIndex);
    cooldown_ = spec.cooldown;

    if (spec.hitscan) {
        const Vec2 origin = shooter.body.pos + dir * (shooter.body.radius + 0.5f);
        const RayHit hit = raycast(terrain_, origin, dir, spec.range);
        float best = hit.hit ? hit.distance : spec.range;
        bool hitWorm = false;
        for (std::size_t j = 0; j < worms_.size(); ++j) {
            if (static_cast<int>(j) == shooterIndex || worms_[j].drowned) continue;
            if (const auto t = rayCircle(origin, dir, best, worms_[j].body.pos, worms_[j].body.radius)) {
                best = *t;
                hitWorm = true;
            }
        }
        const Vec2 end = origin + dir * best;
        emit({EventType::WeaponFired, origin, end, 0.0f, shooterIndex});
        if (hit.hit || hitWorm) explode(end, spec.blastRadius, spec.damage, spec.impulse);
        return;
    }

    const Vec2 spawn = shooter.body.pos + dir * (shooter.body.radius + spec.projectileRadius + 1.5f);
    emit({EventType::WeaponFired, spawn, spawn, 0.0f, shooterIndex});
    if (circleOverlaps(terrain_, spawn, spec.projectileRadius)) {
        // Point blank into a wall: it goes off in your face, as tradition demands.
        explode(spawn, spec.blastRadius, spec.damage, spec.impulse);
        return;
    }
    Projectile p;
    p.weapon = weapon_;
    p.fuseLeft = spec.fuse;
    p.body.pos = spawn;
    p.body.radius = spec.projectileRadius;
    p.body.vel = dir * (spec.minSpeed + charge_ * (spec.maxSpeed - spec.minSpeed));
    projectiles_.push_back(p);
}

void World::updateWorm(int index, float dt, int move, bool jump) {
    Worm& worm = worms_[static_cast<std::size_t>(index)];
    Body& b = worm.body;

    if (b.grounded && circleOverlaps(terrain_, b.pos, b.radius)) {
        // Ground was added on top of us: climb out, or get shoved out by physics.
        if (!liftOutOfTerrain(b, terrain_, static_cast<int>(std::ceil(b.radius * 2.0f)))) b.grounded = false;
    }
    if (b.grounded) {
        if (move != 0) worm.facing = move > 0 ? 1 : -1;
        if (jump) {
            b.vel = {static_cast<float>(worm.facing) * config_.jumpSpeedX, -config_.jumpSpeedY};
            b.grounded = false;
            b.walkRemainder = 0.0f;
        } else {
            stepWalking(b, terrain_, dt, move, config_.walk);
            if (b.grounded) return;
        }
    }

    const Contact contact = stepBallistic(b, terrain_, dt, {0.0f, config_.gravity}, config_.wormBounce);
    if (!contact.hit) return;
    if (contact.impactSpeed > config_.fallDamageSpeed) {
        hurt(index, (contact.impactSpeed - config_.fallDamageSpeed) * config_.fallDamagePerSpeed);
    }
    // Floor-like ground (normal within 60° of straight up) and slow enough: stand.
    if (contact.normal.y < -0.5f && length(b.vel) < config_.landingSpeed) {
        b.grounded = true;
        b.vel = {};
        b.walkRemainder = 0.0f;
    }
}

void World::updateProjectiles(float dt) {
    const float w = static_cast<float>(terrain_.width());
    const float h = static_cast<float>(terrain_.height());
    for (std::size_t i = 0; i < projectiles_.size();) {
        Projectile& p = projectiles_[i];
        const WeaponSpec& spec = config_.weapon(p.weapon);
        const bool timed = spec.fuse > 0.0f;
        bool boom = false;

        if (timed) {
            p.fuseLeft -= dt;
            boom = p.fuseLeft <= 0.0f;
        }
        if (!boom) {
            const Vec2 accel{spec.windAffected ? wind_ : 0.0f, config_.gravity};
            const Contact c = stepBallistic(p.body, terrain_, dt, accel, {spec.restitution, timed ? 0.25f : 0.0f});
            boom = c.hit && !timed;
        }
        if (!boom && !timed) {
            for (const Worm& worm : worms_) {
                if (worm.drowned) continue;
                if (length(worm.body.pos - p.body.pos) < worm.body.radius + p.body.radius) {
                    boom = true;
                    break;
                }
            }
        }

        const Vec2 pos = p.body.pos;
        if (boom) {
            projectiles_.erase(projectiles_.begin() + static_cast<std::ptrdiff_t>(i));
            explode(pos, spec.blastRadius, spec.damage, spec.impulse);
            continue;
        }
        if (pos.x < -kMapMargin || pos.x > w + kMapMargin || pos.y > h + 16.0f) {
            projectiles_.erase(projectiles_.begin() + static_cast<std::ptrdiff_t>(i));
            emit({EventType::ProjectileLost, pos, pos, 0.0f, -1});
            continue;
        }
        ++i;
    }
}

ExplosionReport World::explode(Vec2 centre, float radius, float damage, float impulse) {
    ExplosionReport report;
    removedScratch_.clear();
    report.pixelsRemoved = terrain_.carveCircle(centre, radius, &removedScratch_);

    // A share of the carved pixels is thrown outwards as debris.
    for (const Pixel px : removedScratch_) {
        if (!rng_.chance(config_.debrisFraction)) continue;
        const Vec2 at = pixelCentre(px);
        Vec2 dir = normalized(at - centre);
        if (lengthSq(dir) == 0.0f) dir = {0.0f, -1.0f};
        const float speed = config_.debrisSpeed * rng_.uniform(0.35f, 1.0f);
        const Vec2 vel = dir * speed + Vec2{0.0f, -0.35f * config_.debrisSpeed};
        if (debris_.spawn(at, vel, static_cast<std::uint8_t>(rng_.nextU64() & 0xFF))) ++report.debrisSpawned;
    }

    // Damage and knock-back fall off linearly to zero at the blast's reach,
    // measured to the edge of each worm rather than its centre.
    const float reach = radius * config_.blastReachScale;
    for (std::size_t i = 0; i < worms_.size(); ++i) {
        Worm& w = worms_[i];
        if (w.drowned) continue;
        const Vec2 offset = w.body.pos - centre;
        const float d = std::max(0.0f, length(offset) - w.body.radius);
        if (d >= reach) continue;
        const float falloff = 1.0f - d / reach;
        Vec2 dir = normalized(offset);
        if (lengthSq(dir) == 0.0f) dir = {0.0f, -1.0f};
        // A little extra lift, so blasts throw worms in arcs instead of along the ground.
        w.body.vel += dir * (impulse * falloff) + Vec2{0.0f, -0.35f * impulse * falloff};
        w.body.grounded = false;
        if (w.alive) {
            ++report.wormsHit;
            hurt(static_cast<int>(i), damage * falloff);
        }
    }

    collapseIslands(circleBounds(centre, radius + 2.0f), report);
    emit({EventType::Explosion, centre, centre, radius, -1});
    return report;
}

int World::paint(Vec2 centre, float radius) {
    const int added = terrain_.fillCircle(centre, radius);
    ExplosionReport ignored;
    collapseIslands(circleBounds(centre, radius + 2.0f), ignored);
    return added;
}

void World::collapseIslands(IRect region, ExplosionReport& report) {
    const std::vector<Island> found = islands_.findFloating(terrain_, region, config_.islandSearchLimit);
    for (const Island& island : found) {
        // Spawn bottom rows first: grains that land first then support the
        // ones above, so a collapsing chunk piles up roughly in order.
        std::vector<Pixel> pixels = island.pixels;
        std::sort(pixels.begin(), pixels.end(), [](Pixel a, Pixel b) { return a.y != b.y ? a.y > b.y : a.x < b.x; });
        for (const Pixel px : pixels) {
            debris_.spawn(pixelCentre(px), {}, static_cast<std::uint8_t>(rng_.nextU64() & 0xFF));
        }
        ++report.islands;
        report.islandPixels += static_cast<int>(island.pixels.size());
        const Vec2 mid{static_cast<float>(island.bounds.x) + static_cast<float>(island.bounds.w) * 0.5f,
                       static_cast<float>(island.bounds.y) + static_cast<float>(island.bounds.h) * 0.5f};
        emit({EventType::IslandCollapsed, mid, mid, static_cast<float>(island.pixels.size()), -1});
    }
    removeIslands(terrain_, found);
}

void World::hurt(int index, float amount) {
    Worm& w = worms_[static_cast<std::size_t>(index)];
    if (!w.alive || !(amount > 0.0f)) return;
    w.health -= amount;
    emit({EventType::WormHurt, w.body.pos, w.body.pos, amount, index});
    if (w.health <= 0.0f) {
        w.health = 0.0f;
        w.alive = false;
        emit({EventType::WormDied, w.body.pos, w.body.pos, 0.0f, index});
    }
}

void World::emit(Event e) {
    if (events_.size() >= kMaxQueuedEvents) events_.erase(events_.begin());
    events_.push_back(e);
}

std::vector<Event> World::takeEvents() {
    std::vector<Event> out;
    out.swap(events_);
    return out;
}

std::uint64_t World::hash() const {
    std::uint64_t h = terrain_.hash();
    auto mix = [&h](std::uint64_t v) {
        h ^= v + 0x9E3779B97F4A7C15ULL + (h << 6) + (h >> 2);
    };
    auto mixf = [&mix](float f) { mix(std::bit_cast<std::uint32_t>(f)); };
    for (const Worm& w : worms_) {
        mixf(w.body.pos.x);
        mixf(w.body.pos.y);
        mixf(w.body.vel.x);
        mixf(w.body.vel.y);
        mixf(w.health);
        mix(static_cast<std::uint64_t>(w.alive) | (static_cast<std::uint64_t>(w.body.grounded) << 1));
    }
    for (const Projectile& p : projectiles_) {
        mixf(p.body.pos.x);
        mixf(p.body.pos.y);
    }
    for (const DebrisParticle& d : debris_.particles()) {
        mixf(d.pos.x);
        mixf(d.pos.y);
    }
    mix(rng_.state());
    return h;
}

} // namespace terrain
