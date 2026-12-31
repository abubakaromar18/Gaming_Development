#include <catch2/catch_test_macros.hpp>

#include <stdexcept>

#include "TestHelpers.hpp"
#include "core/Islands.hpp"
#include "core/Rng.hpp"
#include "core/TerrainGen.hpp"

using namespace terrain;
using terrain::test::fillRect;
using terrain::test::flatGround;

TEST_CASE("generation is deterministic per seed and differs across seeds", "[gen]") {
    GenParams p;
    Rng a(7), b(7), c(8);
    const TerrainMask m1 = generateTerrain(p, a);
    const TerrainMask m2 = generateTerrain(p, b);
    const TerrainMask m3 = generateTerrain(p, c);
    CHECK(m1.hash() == m2.hash());
    CHECK(m1.hash() != m3.hash());
}

TEST_CASE("generated maps have bedrock, sea at the coasts and no floating ground", "[gen]") {
    for (std::uint64_t seed = 1; seed <= 8; ++seed) {
        GenParams p;
        Rng rng(seed);
        TerrainMask m = generateTerrain(p, rng);
        // Bedrock spans the whole bottom row.
        for (int x = 0; x < p.width; ++x) REQUIRE(m.fixed(x, p.height - 1));
        // Reasonable amount of ground: neither empty nor solid.
        const double fill = static_cast<double>(m.countSolid()) / (p.width * p.height);
        REQUIRE(fill > 0.25);
        REQUIRE(fill < 0.75);
        // The coasts slope down towards the sea: the edge columns sit well
        // below the average ground level.
        int edgeSurface = 0;
        while (edgeSurface < m.height() && !m.solid(0, edgeSurface)) ++edgeSurface;
        REQUIRE(static_cast<float>(edgeSurface) > (p.groundLevel + 0.1f) * static_cast<float>(p.height));
        IslandFinder finder;
        REQUIRE(finder.findAllFloating(m).empty());
        // The whole map is dirty so a renderer uploads it once.
        REQUIRE(static_cast<int>(m.dirtyChunkCount()) == m.chunkColumns() * m.chunkRows());
    }
}

TEST_CASE("GenParams validation names the bad field", "[gen]") {
    GenParams p;
    p.octaves = 0;
    CHECK_THROWS_AS(p.validate(), std::invalid_argument);
    p = GenParams{};
    p.caveRadiusMax = 1.0f;  // below min
    CHECK_THROWS_AS(p.validate(), std::invalid_argument);
    p = GenParams{};
    p.bedrockDepth = p.height;
    CHECK_THROWS_AS(p.validate(), std::invalid_argument);
    CHECK_NOTHROW(GenParams{}.validate());
}

TEST_CASE("a chunk cut loose from the ground is found as a floating island", "[islands]") {
    TerrainMask m = flatGround(120, 80, 60);
    fillRect(m, 40, 20, 60, 30);  // a floating 20x10 block
    IslandFinder finder;
    auto islands = finder.findFloating(m, {0, 0, 120, 80}, 100000);
    REQUIRE(islands.size() == 1);
    CHECK(islands[0].pixels.size() == 200);
    CHECK(islands[0].bounds == IRect{40, 20, 20, 10});

    CHECK(removeIslands(m, islands) == 200);
    CHECK(finder.findAllFloating(m).empty());
}

TEST_CASE("ground connected to bedrock or the bottom row is anchored", "[islands]") {
    TerrainMask m = flatGround(120, 80, 60);
    fillRect(m, 40, 20, 45, 60);  // a pillar standing on the ground
    IslandFinder finder;
    CHECK(finder.findAllFloating(m).empty());

    TerrainMask noRock(50, 30);
    fillRect(noRock, 10, 10, 20, 30);  // touches the bottom row, no bedrock at all
    CHECK(finder.findAllFloating(noRock).empty());
}

TEST_CASE("diagonal contact does not hold ground up", "[islands]") {
    TerrainMask m = flatGround(60, 40, 30);
    m.setSolid(20, 29, true);   // a pixel on the surface...
    m.setSolid(20, 30, false);  // ...whose support is removed: only corners touch
    IslandFinder finder;
    auto islands = finder.findAllFloating(m);
    REQUIRE(islands.size() == 1);
    CHECK(islands[0].pixels.size() == 1);
    CHECK(islands[0].pixels[0] == Pixel{20, 29});
}

TEST_CASE("cutting a bridge drops the unsupported half", "[islands]") {
    // Two cliffs joined by a bridge; one cliff is hollowed so its top hangs
    // only from the bridge.
    TerrainMask m = flatGround(200, 100, 90);
    fillRect(m, 0, 30, 40, 90);      // left cliff, anchored
    fillRect(m, 40, 30, 160, 36);    // bridge
    fillRect(m, 160, 30, 200, 50);   // right ledge, hanging from the bridge only
    IslandFinder finder;
    REQUIRE(finder.findAllFloating(m).empty());

    m.carveCircle({100.0f, 33.0f}, 6.0f);  // blow the bridge in half
    const auto islands = finder.findFloating(m, circleBounds({100.0f, 33.0f}, 8.0f), 100000);
    REQUIRE(islands.size() == 1);
    CHECK(islands[0].bounds.x > 100);  // the right half falls
    CHECK(islands[0].bounds.right() == 200);
}

TEST_CASE("bounded search matches the full search when the limit is not hit", "[islands]") {
    Rng rng(99);
    for (int trial = 0; trial < 20; ++trial) {
        GenParams p;
        p.width = 256;
        p.height = 160;
        Rng gen(rng.nextU64());
        TerrainMask m = generateTerrain(p, gen);
        const Vec2 c{rng.uniform(20.0f, 236.0f), rng.uniform(40.0f, 140.0f)};
        const float r = rng.uniform(5.0f, 25.0f);
        m.carveCircle(c, r);

        IslandFinder bounded, full;
        const auto local = bounded.findFloating(m, circleBounds(c, r + 2.0f), 256 * 160);
        const auto global = full.findAllFloating(m);
        std::size_t localPixels = 0, globalPixels = 0;
        for (const auto& i : local) localPixels += i.pixels.size();
        for (const auto& i : global) globalPixels += i.pixels.size();
        REQUIRE(local.size() == global.size());
        REQUIRE(localPixels == globalPixels);
    }
}

TEST_CASE("the search limit bounds the work for large connected ground", "[islands]") {
    TerrainMask m = flatGround(1024, 512, 100);
    IslandFinder finder;
    const auto islands = finder.findFloating(m, {500, 100, 4, 4}, 300);
    CHECK(islands.empty());
    CHECK(finder.lastVisited() < 2000);  // never walks the ~420k-pixel continent

    CHECK_THROWS_AS(finder.findFloating(m, {0, 0, 4, 4}, 0), std::invalid_argument);
}
