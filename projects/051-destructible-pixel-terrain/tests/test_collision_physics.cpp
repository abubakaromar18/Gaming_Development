#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <cmath>
#include <stdexcept>

#include "TestHelpers.hpp"
#include "core/Collision.hpp"
#include "core/Physics.hpp"
#include "core/Rng.hpp"

using namespace terrain;
using Catch::Approx;
using terrain::test::fillRect;
using terrain::test::flatGround;
using terrain::test::insideCircle;

TEST_CASE("circle overlap and count agree with a per-pixel reference", "[collision]") {
    Rng rng(5);
    TerrainMask m(128, 96);
    for (int i = 0; i < 3000; ++i) m.setSolid(rng.uniformInt(0, 127), rng.uniformInt(0, 95), true);
    for (int trial = 0; trial < 300; ++trial) {
        const Vec2 c{rng.uniform(-8.0f, 136.0f), rng.uniform(-8.0f, 104.0f)};
        const float r = rng.uniform(0.5f, 12.0f);
        int expected = 0;
        for (int y = 0; y < 96; ++y) {
            for (int x = 0; x < 128; ++x) expected += (m.solid(x, y) && insideCircle(x, y, c, r)) ? 1 : 0;
        }
        REQUIRE(countSolidInCircle(m, c, r) == expected);
        REQUIRE(circleOverlaps(m, c, r) == (expected > 0));
    }
}

TEST_CASE("surface normal points away from the ground", "[collision]") {
    TerrainMask m = flatGround(100, 100, 50);
    const Vec2 up = surfaceNormal(m, {50.0f, 48.0f}, 5.0f);
    CHECK(up.x == Approx(0.0f).margin(1e-4));
    CHECK(up.y == Approx(-1.0f));

    TerrainMask wall(100, 100);
    fillRect(wall, 60, 0, 100, 100);
    const Vec2 left = surfaceNormal(wall, {58.0f, 50.0f}, 5.0f);
    CHECK(left.x == Approx(-1.0f));
    CHECK(left.y == Approx(0.0f).margin(1e-4));

    // A 45° slope rising to the right gives a normal up and to the left.
    TerrainMask slope(100, 100);
    for (int y = 0; y < 100; ++y) slope.fillSpan(y, 100 - y, 100);
    const Vec2 diag = surfaceNormal(slope, {48.0f, 48.0f}, 6.0f);
    CHECK(diag.x < -0.6f);
    CHECK(diag.y < -0.6f);

    CHECK(lengthSq(surfaceNormal(m, {50.0f, 10.0f}, 5.0f)) == 0.0f);  // nothing nearby
}

TEST_CASE("raycast stops at the first solid cell, even a one-pixel wall", "[collision]") {
    TerrainMask m(100, 50);
    for (int y = 0; y < 50; ++y) m.setSolid(60, y, true);  // 1 px thick wall
    const RayHit hit = raycast(m, {10.5f, 20.5f}, {1.0f, 0.0f}, 200.0f);
    REQUIRE(hit.hit);
    CHECK(hit.cell == Pixel{60, 20});
    CHECK(hit.distance == Approx(49.5f));
    CHECK(hit.normal.x == Approx(-1.0f));

    // A steep diagonal through the wall must not slip between cells.
    Rng rng(3);
    for (int i = 0; i < 200; ++i) {
        const float angle = rng.uniform(-1.4f, 1.4f);
        const RayHit h = raycast(m, {30.3f, 25.7f}, {std::cos(angle), std::sin(angle)}, 500.0f);
        const float yAtWall = 25.7f + std::tan(angle) * (60.0f - 30.3f);
        if (yAtWall >= 0.0f && yAtWall < 50.0f) {
            REQUIRE(h.hit);
            REQUIRE(h.cell.x == 60);
        }
    }

    CHECK_FALSE(raycast(m, {10.5f, 20.5f}, {-1.0f, 0.0f}, 200.0f).hit);
    CHECK_FALSE(raycast(m, {10.5f, 20.5f}, {1.0f, 0.0f}, 20.0f).hit);  // out of range
    const RayHit inside = raycast(m, {60.5f, 5.5f}, {0.0f, 1.0f}, 10.0f);
    CHECK(inside.hit);
    CHECK(inside.distance == 0.0f);
    CHECK_THROWS_AS(raycast(m, {0.0f, 0.0f}, {0.0f, 0.0f}, 10.0f), std::invalid_argument);
}

TEST_CASE("rayCircle finds the near intersection", "[collision]") {
    const auto t = rayCircle({0.0f, 0.0f}, {1.0f, 0.0f}, 100.0f, {10.0f, 0.0f}, 2.0f);
    REQUIRE(t);
    CHECK(*t == Approx(8.0f));
    CHECK_FALSE(rayCircle({0.0f, 0.0f}, {-1.0f, 0.0f}, 100.0f, {10.0f, 0.0f}, 2.0f));
    CHECK_FALSE(rayCircle({0.0f, 0.0f}, {1.0f, 0.0f}, 5.0f, {10.0f, 0.0f}, 2.0f));
    CHECK(*rayCircle({10.0f, 0.5f}, {1.0f, 0.0f}, 5.0f, {10.0f, 0.0f}, 2.0f) == 0.0f);
}

TEST_CASE("a dropped body falls, bounces and comes to rest on the ground", "[physics]") {
    TerrainMask m = flatGround(100, 100, 80);
    Body b;
    b.radius = 4.0f;
    b.pos = {50.0f, 20.0f};
    int contacts = 0;
    for (int i = 0; i < 600; ++i) {
        if (stepBallistic(b, m, 1.0f / 120.0f, {0.0f, 400.0f}, {0.4f, 0.3f}).hit) ++contacts;
        REQUIRE_FALSE(circleOverlaps(m, b.pos, b.radius));
    }
    CHECK(contacts > 1);  // it bounced
    CHECK(b.pos.y == Approx(76.5f).margin(0.5f));  // r = 4 above the row-80 surface
    CHECK(std::abs(b.vel.y) < 10.0f);
}

TEST_CASE("fast bodies don't tunnel through thin walls", "[physics]") {
    TerrainMask m(400, 50);
    for (int y = 0; y < 50; ++y) m.setSolid(200, y, true);
    for (float speed : {500.0f, 3000.0f, 20000.0f}) {
        Body b;
        b.radius = 1.0f;
        b.pos = {100.0f, 25.0f};
        b.vel = {speed, 0.0f};
        Contact c;
        for (int i = 0; i < 60 && !c.hit; ++i) c = stepBallistic(b, m, 1.0f / 60.0f, {}, {0.0f, 0.0f});
        REQUIRE(c.hit);
        REQUIRE(b.pos.x < 200.0f);
        REQUIRE(c.normal.x < -0.9f);
        REQUIRE(c.impactSpeed == Approx(speed));
    }
}

TEST_CASE("a buried body is pushed out along the normal", "[physics]") {
    TerrainMask m = flatGround(100, 100, 50);
    Body b;
    b.radius = 3.0f;
    b.pos = {50.0f, 51.0f};  // half in the ground
    const Contact c = stepBallistic(b, m, 1.0f / 120.0f, {}, {});
    CHECK(c.hit);
    CHECK_FALSE(circleOverlaps(m, b.pos, b.radius));
    CHECK(b.pos.y < 48.0f);

    Body lift;
    lift.radius = 3.0f;
    lift.pos = {50.0f, 51.0f};
    CHECK(liftOutOfTerrain(lift, m, 8));
    CHECK_FALSE(circleOverlaps(m, lift.pos, lift.radius));
    lift.pos = {50.0f, 90.0f};
    CHECK_FALSE(liftOutOfTerrain(lift, m, 8));
}

TEST_CASE("walking climbs small steps, stops at walls and walks off cliffs", "[physics]") {
    const WalkParams walk{60.0f, 4, 4};
    const float dt = 1.0f / 120.0f;

    SECTION("a 3 px step is climbed") {
        TerrainMask m = flatGround(200, 100, 80);
        fillRect(m, 100, 77, 200, 80);
        Body b;
        b.radius = 4.0f;
        b.pos = {80.0f, 76.0f};  // resting: the circle just clears the row-80 pixel centres
        b.grounded = true;
        for (int i = 0; i < 120; ++i) stepWalking(b, m, dt, 1, walk);
        CHECK(b.grounded);
        CHECK(b.pos.x > 120.0f);
        CHECK(b.pos.y == Approx(73.0f));
    }
    SECTION("a 10 px wall blocks") {
        TerrainMask m = flatGround(200, 100, 80);
        fillRect(m, 100, 70, 200, 80);
        Body b;
        b.radius = 4.0f;
        b.pos = {80.0f, 76.0f};  // resting: the circle just clears the row-80 pixel centres
        b.grounded = true;
        for (int i = 0; i < 120; ++i) stepWalking(b, m, dt, 1, walk);
        CHECK(b.grounded);
        CHECK(b.pos.x < 100.0f);
        CHECK(b.pos.x > 94.0f);
    }
    SECTION("walking down a gentle slope keeps contact") {
        TerrainMask m(200, 120);
        for (int x = 0; x < 200; ++x) {
            for (int y = 60 + x / 3; y < 120; ++y) m.setSolid(x, y, true);
        }
        Body b;
        b.radius = 4.0f;
        b.pos = {20.0f, 70.0f};  // start buried, then stand on the surface
        b.grounded = true;
        REQUIRE(liftOutOfTerrain(b, m, 12));
        for (int i = 0; i < 240; ++i) stepWalking(b, m, dt, 1, walk);
        CHECK(b.grounded);
        CHECK(b.pos.x > 130.0f);
        CHECK(circleOverlaps(m, b.pos + Vec2{0.0f, 1.0f}, b.radius));
    }
    SECTION("a cliff edge turns walking into falling") {
        TerrainMask m(200, 100);
        fillRect(m, 0, 50, 100, 100);
        Body b;
        b.radius = 4.0f;
        b.pos = {90.0f, 45.0f};
        b.grounded = true;
        for (int i = 0; i < 120 && b.grounded; ++i) stepWalking(b, m, dt, 1, walk);
        CHECK_FALSE(b.grounded);
        CHECK(b.vel.x == Approx(60.0f));
    }
}
