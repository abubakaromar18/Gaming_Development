#pragma once

#include <cstdint>
#include <vector>

#include "core/Debris.hpp"
#include "core/Islands.hpp"
#include "core/Math.hpp"
#include "core/Physics.hpp"
#include "core/Rng.hpp"
#include "core/TerrainMask.hpp"
#include "core/WorldConfig.hpp"

namespace terrain {

struct Worm {
    Body body;
    float health = 100.0f;
    bool alive = true;
    bool drowned = false;   // fell into the sea; no longer simulated
    int facing = 1;         // +1 right, -1 left
    float aim = 0.35f;      // radians above horizontal, in the facing direction
};

struct Projectile {
    Body body;
    Weapon weapon = Weapon::Bazooka;
    float fuseLeft = 0.0f;
};

// One frame's worth of input for the player-controlled worm (worm 0).
struct PlayerInput {
    int move = 0;           // -1, 0, +1
    bool jump = false;
    int aim = 0;            // -1 down, +1 up
    bool fire = false;      // held state; charged weapons fire on release
    int selectWeapon = -1;  // 0..kWeaponCount-1 to switch
};

enum class EventType : std::uint8_t {
    Explosion,        // pos = centre, amount = blast radius
    IslandCollapsed,  // pos = island centre, amount = pixels
    WormHurt,         // worm, amount = damage
    WormDied,
    WormDrowned,
    WeaponFired,      // pos = muzzle, target = hitscan end point (or muzzle)
    ProjectileLost,   // left the map without exploding
};

struct Event {
    EventType type = EventType::Explosion;
    Vec2 pos;
    Vec2 target;
    float amount = 0.0f;
    int worm = -1;
};

struct ExplosionReport {
    int pixelsRemoved = 0;
    int debrisSpawned = 0;
    int islands = 0;
    int islandPixels = 0;
    int wormsHit = 0;
};

// The whole simulation: terrain, worms, projectiles and debris. Pure and
// deterministic: time arrives as dt, randomness comes from the seed, and two
// worlds fed the same inputs produce identical hash() values.
class World {
public:
    // Throws std::invalid_argument if the config is invalid.
    World(TerrainMask terrain, WorldConfig config, std::uint64_t seed);

    // Drops a new worm onto the ground in column x. Returns its index.
    int addWorm(float x);

    void step(float dt, const PlayerInput& input);

    // Carves a crater, throws debris, damages and knocks back worms, and
    // collapses any ground the crater cut loose.
    ExplosionReport explode(Vec2 centre, float radius, float damage, float impulse);

    // Adds ground. Anything painted in mid-air collapses into falling sand.
    int paint(Vec2 centre, float radius);

    float wind() const { return wind_; }
    void setWind(float wind);
    void randomizeWind();

    Weapon weapon() const { return weapon_; }
    float charge() const { return charge_; }
    bool charging() const { return charging_; }
    Vec2 aimDirection(int worm) const;

    const TerrainMask& terrain() const { return terrain_; }
    TerrainMask& terrain() { return terrain_; }
    const std::vector<Worm>& worms() const { return worms_; }
    const std::vector<Projectile>& projectiles() const { return projectiles_; }
    const DebrisSystem& debris() const { return debris_; }
    const WorldConfig& config() const { return config_; }
    const IslandFinder& islandFinder() const { return islands_; }
    double time() const { return time_; }

    std::vector<Event> takeEvents();
    std::uint64_t hash() const;

private:
    void updatePlayerControls(float dt, const PlayerInput& input);
    void updateWorm(int index, float dt, int move, bool jump);
    void updateProjectiles(float dt);
    void fire(Worm& shooter, int shooterIndex);
    void hurt(int index, float amount);
    void collapseIslands(IRect region, ExplosionReport& report);
    void emit(Event e);

    WorldConfig config_;
    TerrainMask terrain_;
    Rng rng_;
    DebrisSystem debris_;
    IslandFinder islands_;
    std::vector<Worm> worms_;
    std::vector<Projectile> projectiles_;
    std::vector<Event> events_;
    std::vector<Pixel> removedScratch_;
    Weapon weapon_ = Weapon::Bazooka;
    float wind_ = 0.0f;
    float charge_ = 0.0f;
    float cooldown_ = 0.0f;
    bool charging_ = false;
    bool prevFire_ = false;
    double time_ = 0.0;
};

} // namespace terrain
