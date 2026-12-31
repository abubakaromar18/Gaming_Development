#include "core/WorldConfig.hpp"

#include <cmath>
#include <stdexcept>
#include <string>

namespace terrain {

namespace {

void require(bool ok, const std::string& message) {
    if (!ok) throw std::invalid_argument("WorldConfig: " + message);
}

bool finitePositive(float v) { return std::isfinite(v) && v > 0.0f; }
bool finiteNonNegative(float v) { return std::isfinite(v) && v >= 0.0f; }
bool unit(float v) { return v >= 0.0f && v <= 1.0f; }

} // namespace

std::array<WeaponSpec, kWeaponCount> defaultWeapons() {
    WeaponSpec bazooka;
    bazooka.name = "Bazooka";
    bazooka.blastRadius = 22.0f;
    bazooka.damage = 45.0f;
    bazooka.impulse = 240.0f;
    bazooka.minSpeed = 90.0f;
    bazooka.maxSpeed = 440.0f;
    bazooka.windAffected = true;

    WeaponSpec grenade;
    grenade.name = "Grenade";
    grenade.blastRadius = 26.0f;
    grenade.damage = 50.0f;
    grenade.impulse = 260.0f;
    grenade.minSpeed = 60.0f;
    grenade.maxSpeed = 340.0f;
    grenade.fuse = 3.0f;
    grenade.restitution = 0.45f;
    grenade.projectileRadius = 2.5f;
    grenade.cooldown = 0.8f;

    WeaponSpec shotgun;
    shotgun.name = "Shotgun";
    shotgun.blastRadius = 7.0f;
    shotgun.damage = 25.0f;
    shotgun.impulse = 150.0f;
    shotgun.range = 420.0f;
    shotgun.cooldown = 0.45f;
    shotgun.hitscan = true;
    shotgun.charged = false;

    return {bazooka, grenade, shotgun};
}

void WorldConfig::validate() const {
    require(finitePositive(gravity), "gravity must be > 0");
    require(finiteNonNegative(maxWind), "maxWind must be >= 0");
    require(wormRadius >= 1.0f && wormRadius <= 32.0f, "wormRadius must be 1..32");
    require(finitePositive(wormHealth), "wormHealth must be > 0");
    require(finitePositive(walk.speed), "walk.speed must be > 0");
    require(walk.maxStepUp >= 0 && walk.maxStepDown >= 0, "walk step limits must be >= 0");
    require(finiteNonNegative(jumpSpeedX) && finiteNonNegative(jumpSpeedY), "jump speeds must be >= 0");
    require(unit(wormBounce.restitution) && unit(wormBounce.friction), "wormBounce values must be in [0, 1]");
    require(finiteNonNegative(landingSpeed), "landingSpeed must be >= 0");
    require(finiteNonNegative(fallDamageSpeed) && finiteNonNegative(fallDamagePerSpeed), "fall damage values must be >= 0");
    require(finitePositive(aimSpeed) && finitePositive(chargeRate), "aimSpeed and chargeRate must be > 0");
    require(finitePositive(blastReachScale), "blastReachScale must be > 0");
    require(unit(debrisFraction), "debrisFraction must be in [0, 1]");
    require(finiteNonNegative(debrisSpeed), "debrisSpeed must be >= 0");
    require(debrisCapacity > 0, "debrisCapacity must be > 0");
    require(islandSearchLimit >= 1, "islandSearchLimit must be >= 1");
    require(debris.maxSlides >= 0 && debris.maxClimb >= 0, "debris slide/climb limits must be >= 0");
    require(finiteNonNegative(debris.drag), "debris.drag must be >= 0");

    for (const WeaponSpec& w : weapons) {
        const std::string n = "weapon '" + std::string(w.name) + "': ";
        require(!w.name.empty(), "every weapon needs a name");
        require(finitePositive(w.blastRadius) && w.blastRadius <= 256.0f, n + "blastRadius must be in (0, 256]");
        require(finiteNonNegative(w.damage) && finiteNonNegative(w.impulse), n + "damage and impulse must be >= 0");
        require(finiteNonNegative(w.cooldown), n + "cooldown must be >= 0");
        if (w.hitscan) {
            require(finitePositive(w.range), n + "hitscan weapons need range > 0");
        } else {
            require(finiteNonNegative(w.minSpeed) && w.maxSpeed >= w.minSpeed && std::isfinite(w.maxSpeed),
                    n + "need 0 <= minSpeed <= maxSpeed");
            require(finiteNonNegative(w.fuse), n + "fuse must be >= 0");
            require(unit(w.restitution), n + "restitution must be in [0, 1]");
            require(w.projectileRadius >= 0.5f && w.projectileRadius <= 16.0f, n + "projectileRadius must be 0.5..16");
        }
    }
}

} // namespace terrain
