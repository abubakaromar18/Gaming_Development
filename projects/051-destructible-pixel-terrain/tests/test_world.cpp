#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <stdexcept>

#include "TestHelpers.hpp"
#include "core/Collision.hpp"
#include "core/FixedStep.hpp"
#include "core/TerrainGen.hpp"
#include "core/World.hpp"

using namespace terrain;
using Catch::Approx;
using terrain::test::fillRect;
using terrain::test::flatGround;

namespace {

constexpr float kDt = 1.0f / 120.0f;

void run(World& world, int ticks, const PlayerInput& input = {}) {
    for (int i = 0; i < ticks; ++i) world.step(kDt, input);
}

bool hasEvent(const std::vector<Event>& events, EventType type) {
    return std::any_of(events.begin(), events.end(), [type](const Event& e) { return e.type == type; });
}

// Holds fire for `seconds`, then releases.
void chargeAndFire(World& world, float seconds) {
    PlayerInput hold;
    hold.fire = true;
    run(world, static_cast<int>(seconds / kDt), hold);
    run(world, 1);
}

} // namespace

TEST_CASE("config validation rejects nonsense", "[world]") {
    WorldConfig c;
    CHECK_NOTHROW(c.validate());
    c.debrisFraction = 1.5f;
    CHECK_THROWS_AS(c.validate(), std::invalid_argument);
    c = WorldConfig{};
    c.weapons[0].maxSpeed = 1.0f;  // below minSpeed
    CHECK_THROWS_AS(c.validate(), std::invalid_argument);
    c = WorldConfig{};
    c.weapons[2].range = 0.0f;  // hitscan without range
    CHECK_THROWS_AS(World(flatGround(64, 64, 40), c, 1), std::invalid_argument);
}

TEST_CASE("worms are dropped onto the ground and stay there", "[world]") {
    World world(flatGround(200, 120, 90), WorldConfig{}, 1);
    const int a = world.addWorm(50.0f);
    run(world, 240);
    const Worm& w = world.worms()[static_cast<std::size_t>(a)];
    CHECK(w.body.grounded);
    CHECK_FALSE(circleOverlaps(world.terrain(), w.body.pos, w.body.radius));
    CHECK(circleOverlaps(world.terrain(), w.body.pos + Vec2{0.0f, 1.0f}, w.body.radius));
    CHECK(w.body.pos.x == 50.0f);
}

TEST_CASE("an explosion carves a crater, hurts and throws nearby worms", "[world]") {
    World world(flatGround(800, 150, 100), WorldConfig{}, 2);
    const int nearIdx = world.addWorm(400.0f);
    const int farIdx = world.addWorm(600.0f);
    run(world, 10);
    world.takeEvents();

    const int before = world.terrain().countSolid();
    const ExplosionReport r = world.explode({390.0f, 100.0f}, 20.0f, 50.0f, 250.0f);
    CHECK(r.pixelsRemoved > 500);
    CHECK(world.terrain().countSolid() == before - r.pixelsRemoved);
    CHECK(r.debrisSpawned > 0);
    CHECK(r.wormsHit == 1);

    const Worm& nearWorm = world.worms()[static_cast<std::size_t>(nearIdx)];
    const Worm& farWorm = world.worms()[static_cast<std::size_t>(farIdx)];
    CHECK(nearWorm.health < 100.0f);
    CHECK(nearWorm.health > 50.0f);  // damage falls off with distance
    CHECK(nearWorm.body.vel.x > 0.0f);  // thrown away from the blast
    CHECK(nearWorm.body.vel.y < 0.0f);  // and upwards
    CHECK_FALSE(nearWorm.body.grounded);
    CHECK(farWorm.health == 100.0f);

    const auto events = world.takeEvents();
    CHECK(hasEvent(events, EventType::Explosion));
    CHECK(hasEvent(events, EventType::WormHurt));

    run(world, 600);
    CHECK(world.worms()[static_cast<std::size_t>(nearIdx)].body.grounded);  // landed again
}

TEST_CASE("blasting the support out from under a ledge collapses it into sand", "[world]") {
    TerrainMask m = flatGround(240, 160, 140);
    fillRect(m, 100, 60, 120, 140);   // a pillar
    fillRect(m, 120, 60, 200, 70);    // a ledge hanging off it
    World world(std::move(m), WorldConfig{}, 3);
    const int before = world.terrain().countSolid();

    const ExplosionReport r = world.explode({110.0f, 100.0f}, 14.0f, 0.0f, 0.0f);
    REQUIRE(r.islands >= 1);
    CHECK(r.islandPixels > 800);  // the ledge and the top of the pillar
    const auto events = world.takeEvents();
    CHECK(hasEvent(events, EventType::IslandCollapsed));

    // Let everything land; the island's pixels come back as ground.
    run(world, 1200);
    CHECK(world.debris().size() == 0);
    const int after = world.terrain().countSolid();
    CHECK(after >= before - r.pixelsRemoved);  // island pixels all resettled (plus some crater debris)
    CHECK(after <= before - r.pixelsRemoved + r.debrisSpawned);
    IslandFinder finder;
    CHECK(finder.findAllFloating(world.terrain()).empty());
}

TEST_CASE("the player walks, turns, jumps and aims", "[world]") {
    World world(flatGround(400, 150, 100), WorldConfig{}, 4);
    world.addWorm(100.0f);
    run(world, 10);
    const float x0 = world.worms()[0].body.pos.x;

    PlayerInput right;
    right.move = 1;
    run(world, 120, right);
    CHECK(world.worms()[0].body.pos.x == Approx(x0 + 40.0f).margin(1.0f));
    CHECK(world.worms()[0].facing == 1);

    PlayerInput left;
    left.move = -1;
    run(world, 12, left);
    CHECK(world.worms()[0].facing == -1);

    PlayerInput jump;
    jump.jump = true;
    world.step(kDt, jump);
    CHECK_FALSE(world.worms()[0].body.grounded);
    const float groundY = world.worms()[0].body.pos.y;
    run(world, 20);
    CHECK(world.worms()[0].body.pos.y < groundY - 5.0f);
    run(world, 240);
    CHECK(world.worms()[0].body.grounded);

    PlayerInput aimUp;
    aimUp.aim = 1;
    run(world, 600, aimUp);
    CHECK(world.worms()[0].aim == Approx(1.45f));
    const Vec2 dir = world.aimDirection(0);
    CHECK(dir.y < -0.9f);
    CHECK(dir.x < 0.0f);  // facing left
}

TEST_CASE("a charged bazooka shot flies, lands and explodes", "[world]") {
    World world(flatGround(600, 200, 150), WorldConfig{}, 5);
    world.addWorm(100.0f);
    run(world, 10);
    world.takeEvents();

    chargeAndFire(world, 0.5f);
    REQUIRE(world.projectiles().size() == 1);
    CHECK(world.charge() == 0.0f);
    const auto fired = world.takeEvents();
    CHECK(hasEvent(fired, EventType::WeaponFired));

    run(world, 600);
    CHECK(world.projectiles().empty());
    const auto events = world.takeEvents();
    REQUIRE(hasEvent(events, EventType::Explosion));
    const auto boom = std::find_if(events.begin(), events.end(), [](const Event& e) { return e.type == EventType::Explosion; });
    CHECK(boom->pos.x > 150.0f);  // landed downrange, to the right
}

TEST_CASE("wind pushes rockets but not grenades", "[world]") {
    auto landingX = [](Weapon weapon, float wind) {
        World world(flatGround(1200, 300, 250), WorldConfig{}, 6);
        world.addWorm(300.0f);
        run(world, 10);
        world.setWind(wind);
        PlayerInput select;
        select.selectWeapon = static_cast<int>(weapon);
        world.step(kDt, select);
        world.takeEvents();
        chargeAndFire(world, 0.6f);
        for (int i = 0; i < 1200; ++i) {
            world.step(kDt, {});
            for (const Event& e : world.takeEvents()) {
                if (e.type == EventType::Explosion) return e.pos.x;
            }
        }
        return -1.0f;
    };
    const float calm = landingX(Weapon::Bazooka, 0.0f);
    const float tail = landingX(Weapon::Bazooka, 80.0f);
    const float head = landingX(Weapon::Bazooka, -80.0f);
    REQUIRE(calm > 0.0f);
    CHECK(tail > calm + 10.0f);
    CHECK(head < calm - 10.0f);
    CHECK(landingX(Weapon::Grenade, 80.0f) == landingX(Weapon::Grenade, 0.0f));
}

TEST_CASE("grenades bounce until the fuse runs out", "[world]") {
    World world(flatGround(600, 200, 150), WorldConfig{}, 7);
    world.addWorm(100.0f);
    run(world, 10);
    PlayerInput select;
    select.selectWeapon = static_cast<int>(Weapon::Grenade);
    world.step(kDt, select);
    chargeAndFire(world, 0.3f);
    REQUIRE(world.projectiles().size() == 1);
    world.takeEvents();

    run(world, static_cast<int>(2.5f / kDt));
    CHECK(world.projectiles().size() == 1);  // still ticking after hitting the ground
    CHECK_FALSE(hasEvent(world.takeEvents(), EventType::Explosion));
    run(world, static_cast<int>(1.0f / kDt));
    CHECK(world.projectiles().empty());
    CHECK(hasEvent(world.takeEvents(), EventType::Explosion));
}

TEST_CASE("the shotgun is hitscan: it hits the first worm or wall on the ray", "[world]") {
    World world(flatGround(400, 150, 100), WorldConfig{}, 8);
    world.addWorm(100.0f);
    const int target = world.addWorm(200.0f);
    run(world, 10);
    PlayerInput select;
    select.selectWeapon = static_cast<int>(Weapon::Shotgun);
    world.step(kDt, select);

    // Aim level, then fire.
    PlayerInput down;
    down.aim = -1;
    run(world, static_cast<int>(0.35f / 1.8f / kDt), down);
    world.takeEvents();
    PlayerInput shoot;
    shoot.fire = true;
    world.step(kDt, shoot);
    const auto events = world.takeEvents();
    const auto shot = std::find_if(events.begin(), events.end(), [](const Event& e) { return e.type == EventType::WeaponFired; });
    REQUIRE(shot != events.end());
    CHECK(shot->target.x == Approx(195.0f).margin(1.5f));
    CHECK(world.worms()[static_cast<std::size_t>(target)].health < 100.0f);
}

TEST_CASE("worms that fall off the island drown", "[world]") {
    TerrainMask m(200, 100);
    fillRect(m, 0, 60, 100, 100);
    World world(std::move(m), WorldConfig{}, 9);
    world.addWorm(90.0f);
    PlayerInput right;
    right.move = 1;
    run(world, 600, right);
    const Worm& w = world.worms()[0];
    CHECK(w.drowned);
    CHECK_FALSE(w.alive);
    const auto events = world.takeEvents();
    CHECK(hasEvent(events, EventType::WormDrowned));
    CHECK(hasEvent(events, EventType::WormDied));
}

TEST_CASE("long falls hurt; enough damage kills", "[world]") {
    TerrainMask m = flatGround(200, 600, 560);
    World world(std::move(m), WorldConfig{}, 10);
    const int idx = world.addWorm(100.0f);
    world.explode({100.0f, 560.0f}, 4.0f, 0.0f, 900.0f);  // launch it high
    run(world, 1200);
    const Worm& w = world.worms()[static_cast<std::size_t>(idx)];
    CHECK(w.health < 100.0f);

    world.explode(w.body.pos, 10.0f, 500.0f, 0.0f);
    CHECK_FALSE(world.worms()[static_cast<std::size_t>(idx)].alive);
    CHECK(hasEvent(world.takeEvents(), EventType::WormDied));
}

TEST_CASE("painting in mid-air collapses into sand; painting on a worm lifts it", "[world]") {
    World world(flatGround(200, 120, 100), WorldConfig{}, 11);
    world.addWorm(50.0f);
    run(world, 10);
    const int before = world.terrain().countSolid();
    const int added = world.paint({150.0f, 30.0f}, 6.0f);
    CHECK(added > 0);
    CHECK(world.terrain().countSolid() == before);  // it all turned into falling grains
    CHECK(world.debris().size() == static_cast<std::size_t>(added));
    run(world, 600);
    CHECK(world.terrain().countSolid() == before + added);

    const float y0 = world.worms()[0].body.pos.y;
    world.paint(world.worms()[0].body.pos + Vec2{0.0f, 4.0f}, 3.0f);
    run(world, 30);
    CHECK(world.worms()[0].body.pos.y < y0);
    CHECK_FALSE(circleOverlaps(world.terrain(), world.worms()[0].body.pos, world.worms()[0].body.radius));
}

TEST_CASE("same seed and inputs give the same world; dt is validated", "[world]") {
    auto simulate = [](std::uint64_t seed) {
        Rng gen(seed);
        World world(generateTerrain(GenParams{}, gen), WorldConfig{}, seed);
        world.addWorm(200.0f);
        world.addWorm(400.0f);
        world.randomizeWind();
        PlayerInput input;
        for (int i = 0; i < 900; ++i) {
            input.move = (i / 150) % 2 == 0 ? 1 : -1;
            input.fire = i % 240 < 50;
            input.aim = i < 60 ? 1 : 0;
            world.step(kDt, input);
            if (i % 200 == 100) world.explode({300.0f, 200.0f}, 18.0f, 30.0f, 200.0f);
        }
        return world.hash();
    };
    CHECK(simulate(21) == simulate(21));
    CHECK(simulate(21) != simulate(22));

    World world(flatGround(64, 64, 40), WorldConfig{}, 1);
    CHECK_THROWS_AS(world.step(-0.1f, {}), std::invalid_argument);
    CHECK_NOTHROW(world.step(0.0f, {}));
}

TEST_CASE("fixed stepper runs whole steps and drops backlog after a stall", "[world]") {
    FixedStepper stepper(1.0 / 120.0, 8);
    CHECK(stepper.advance(0.025) == 3);
    CHECK(stepper.alpha() == Approx(0.0).margin(1e-9));
    CHECK(stepper.advance(0.004) == 0);
    CHECK(stepper.alpha() == Approx(0.48));
    CHECK(stepper.advance(5.0) == 8);
    CHECK(stepper.alpha() == 0.0);
    CHECK_THROWS_AS(FixedStepper(0.0, 1), std::invalid_argument);
}
