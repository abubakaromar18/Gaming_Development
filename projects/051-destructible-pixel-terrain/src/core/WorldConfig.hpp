#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

#include "core/Debris.hpp"
#include "core/Physics.hpp"

namespace terrain {

enum class Weapon : std::uint8_t { Bazooka = 0, Grenade = 1, Shotgun = 2 };
inline constexpr int kWeaponCount = 3;

// Everything that distinguishes one weapon from another is data, so balancing
// (or adding a weapon) never touches the simulation code.
struct WeaponSpec {
    std::string_view name;
    float blastRadius = 20.0f;   // crater radius in pixels
    float damage = 40.0f;        // at the centre; falls off linearly
    float impulse = 220.0f;      // knock-back speed at the centre
    float minSpeed = 100.0f;     // launch speed at zero charge
    float maxSpeed = 420.0f;     // launch speed at full charge
    float fuse = 0.0f;           // seconds until detonation; 0 = on contact
    float restitution = 0.0f;    // bounciness (grenades)
    float projectileRadius = 2.0f;
    float range = 0.0f;          // hitscan reach
    float cooldown = 0.6f;       // seconds between shots
    bool windAffected = false;
    bool hitscan = false;        // instant ray instead of a projectile
    bool charged = true;         // hold to charge, release to fire
};

std::array<WeaponSpec, kWeaponCount> defaultWeapons();

struct WorldConfig {
    float gravity = 400.0f;            // px/s², +y is down
    float maxWind = 90.0f;             // px/s² sideways on wind-affected projectiles

    float wormRadius = 5.0f;
    float wormHealth = 100.0f;
    WalkParams walk{40.0f, 4, 4};
    float jumpSpeedX = 70.0f;
    float jumpSpeedY = 170.0f;
    BallisticParams wormBounce{0.25f, 0.35f};
    float landingSpeed = 45.0f;        // slower than this on floor-like ground = standing
    float fallDamageSpeed = 280.0f;    // impact speed that starts to hurt
    float fallDamagePerSpeed = 0.2f;   // health per px/s above that

    float aimSpeed = 1.8f;             // radians per second
    float chargeRate = 1.0f;           // full charge per second

    float blastReachScale = 1.6f;      // damage reaches this × crater radius
    float debrisFraction = 0.3f;       // share of carved pixels thrown as debris
    float debrisSpeed = 170.0f;
    std::size_t debrisCapacity = 20000;
    int islandSearchLimit = 8000;      // flood fills bigger than this count as anchored
    DebrisParams debris{};

    std::array<WeaponSpec, kWeaponCount> weapons = defaultWeapons();

    const WeaponSpec& weapon(Weapon w) const { return weapons[static_cast<std::size_t>(w)]; }

    // Throws std::invalid_argument naming the first bad field.
    void validate() const;
};

} // namespace terrain
