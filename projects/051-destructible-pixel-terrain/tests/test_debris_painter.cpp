#include <catch2/catch_test_macros.hpp>

#include <stdexcept>
#include <vector>

#include "TestHelpers.hpp"
#include "core/Debris.hpp"
#include "core/Islands.hpp"
#include "core/Painter.hpp"
#include "core/Rng.hpp"

using namespace terrain;
using terrain::test::fillRect;
using terrain::test::flatGround;

namespace {

int runUntilSettled(DebrisSystem& debris, TerrainMask& m, Rng& rng, int maxSteps = 4000) {
    DebrisParams params;
    int lost = 0;
    for (int i = 0; i < maxSteps && debris.size() > 0; ++i) lost += debris.step(m, 1.0f / 120.0f, params, rng).lost;
    return lost;
}

} // namespace

TEST_CASE("a grain falls and settles on the ground", "[debris]") {
    TerrainMask m = flatGround(64, 64, 50);
    DebrisSystem debris(16);
    Rng rng(1);
    REQUIRE(debris.spawn({20.5f, 5.5f}, {}, 0));
    CHECK(runUntilSettled(debris, m, rng) == 0);
    CHECK(debris.size() == 0);
    CHECK(m.solid(20, 49));
}

TEST_CASE("grains pile into a heap instead of a one-pixel column", "[debris]") {
    TerrainMask m = flatGround(128, 128, 120);
    const int before = m.countSolid();
    DebrisSystem debris(1000);
    Rng rng(2);
    for (int i = 0; i < 400; ++i) debris.spawn({64.5f, 10.5f - static_cast<float>(i) * 0.5f}, {}, 0);
    CHECK(runUntilSettled(debris, m, rng, 20000) == 0);
    CHECK(m.countSolid() == before + 400);  // every grain became ground
    int height = 0;
    while (m.solid(64, 119 - height)) ++height;
    CHECK(height < 100);  // spread sideways
    CHECK(height > 5);
    IslandFinder finder;
    CHECK(finder.findAllFloating(m).empty());  // settled sand is supported
}

TEST_CASE("a collapsing island keeps every pixel when it lands", "[debris]") {
    TerrainMask m = flatGround(160, 120, 100);
    fillRect(m, 50, 20, 90, 40);
    const int before = m.countSolid();
    IslandFinder finder;
    const auto islands = finder.findAllFloating(m);
    REQUIRE(islands.size() == 1);
    DebrisSystem debris(4000);
    for (const Pixel p : islands[0].pixels) {
        debris.spawn({static_cast<float>(p.x) + 0.5f, static_cast<float>(p.y) + 0.5f}, {}, 0);
    }
    removeIslands(m, islands);
    Rng rng(3);
    CHECK(runUntilSettled(debris, m, rng) == 0);
    CHECK(m.countSolid() == before);
    CHECK(finder.findAllFloating(m).empty());
}

TEST_CASE("grains that leave the map are lost; a full pool drops spawns", "[debris]") {
    TerrainMask m(32, 32);  // no ground at all
    DebrisSystem debris(2);
    Rng rng(4);
    CHECK(debris.spawn({5.0f, 5.0f}, {0.0f, 50.0f}, 0));
    CHECK(debris.spawn({5.0f, 5.0f}, {-300.0f, 0.0f}, 0));
    CHECK_FALSE(debris.spawn({5.0f, 5.0f}, {}, 0));
    CHECK(debris.dropped() == 1);
    CHECK(runUntilSettled(debris, m, rng) == 2);
    CHECK(m.countSolid() == 0);
    CHECK_THROWS_AS(DebrisSystem(0), std::invalid_argument);
}

TEST_CASE("fast debris stops at walls instead of passing through", "[debris]") {
    TerrainMask m = flatGround(200, 64, 60);
    for (int y = 0; y < 60; ++y) m.setSolid(150, y, true);
    DebrisSystem debris(4);
    Rng rng(5);
    debris.spawn({20.5f, 30.5f}, {4000.0f, 0.0f}, 0);
    CHECK(runUntilSettled(debris, m, rng) == 0);
    int rightOfWall = 0;
    for (int x = 151; x < 200; ++x) rightOfWall += m.solid(x, 59) ? 1 : 0;
    CHECK(rightOfWall == 0);
    CHECK(m.solid(149, 59));  // slid down the wall and settled at its foot
}

TEST_CASE("painter colours grass, dirt, cave ceilings and bedrock", "[painter]") {
    TerrainMask m = flatGround(64, 64, 20, 4);
    m.carveSpan(40, 0, 64);  // a one-row cave
    const Painter painter(9);

    CHECK(painter.colourAt(m, 10, 5) == Rgba{});  // air is transparent
    const Rgba grass = painter.colourAt(m, 10, 20);
    const Rgba dirt = painter.colourAt(m, 10, 30);
    const Rgba ceiling = painter.colourAt(m, 10, 39);
    const Rgba rock = painter.colourAt(m, 10, 62);
    CHECK(grass.g > grass.r);
    CHECK(dirt.r > dirt.g);
    CHECK(ceiling.r < dirt.r);
    CHECK(rock.b >= rock.r);
    CHECK(grass.a == 255);

    // Same seed, same colours; region painting matches per-pixel colouring.
    std::vector<Rgba> buffer(16 * 8);
    painter.paintRegion(m, {8, 18, 16, 8}, buffer);
    for (int y = 0; y < 8; ++y) {
        for (int x = 0; x < 16; ++x) {
            REQUIRE(buffer[static_cast<std::size_t>(y * 16 + x)] == painter.colourAt(m, 8 + x, 18 + y));
        }
    }
    std::vector<Rgba> tooSmall(4);
    CHECK_THROWS_AS(painter.paintRegion(m, {0, 0, 4, 4}, tooSmall), std::invalid_argument);
}
