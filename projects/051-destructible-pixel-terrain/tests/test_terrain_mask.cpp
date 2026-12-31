#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <stdexcept>

#include "TestHelpers.hpp"
#include "core/Rng.hpp"
#include "core/TerrainMask.hpp"

using namespace terrain;
using terrain::test::flatGround;
using terrain::test::insideCircle;

TEST_CASE("mask rejects invalid sizes", "[mask]") {
    CHECK_THROWS_AS(TerrainMask(0, 10), std::invalid_argument);
    CHECK_THROWS_AS(TerrainMask(10, -1), std::invalid_argument);
    CHECK_THROWS_AS(TerrainMask(TerrainMask::kMaxDimension + 1, 4), std::invalid_argument);
    CHECK_THROWS_AS(TerrainMask(10, 10, -1), std::invalid_argument);
}

TEST_CASE("single pixels set, clear and read back; out of bounds is air", "[mask]") {
    TerrainMask m(130, 5);  // three words per row, the last one partial
    CHECK(m.setSolid(0, 0, true));
    CHECK(m.setSolid(63, 1, true));
    CHECK(m.setSolid(64, 1, true));
    CHECK(m.setSolid(129, 4, true));
    CHECK_FALSE(m.setSolid(129, 4, true));  // no change
    CHECK(m.solid(0, 0));
    CHECK(m.solid(63, 1));
    CHECK(m.solid(64, 1));
    CHECK(m.solid(129, 4));
    CHECK_FALSE(m.solid(62, 1));
    CHECK(m.countSolid() == 4);
    CHECK(m.setSolid(63, 1, false));
    CHECK(m.countSolid() == 3);

    CHECK_FALSE(m.solid(-1, 0));
    CHECK_FALSE(m.solid(130, 0));
    CHECK_FALSE(m.solid(0, 5));
    CHECK_FALSE(m.setSolid(-3, 2, true));
}

TEST_CASE("span fill and carve work across word boundaries and clip to the map", "[mask]") {
    TerrainMask m(200, 3);
    CHECK(m.fillSpan(1, 10, 150) == 140);
    CHECK(m.fillSpan(1, 0, 20) == 10);  // only the 10 new pixels count
    CHECK(m.countSolidInSpan(1, 0, 200) == 150);
    CHECK(m.countSolidInSpan(1, 60, 70) == 10);
    CHECK(m.carveSpan(1, 63, 129) == 66);
    CHECK(m.countSolidInSpan(1, 0, 200) == 84);
    CHECK_FALSE(m.solid(63, 1));
    CHECK(m.solid(62, 1));
    CHECK_FALSE(m.solid(128, 1));
    CHECK(m.solid(129, 1));

    CHECK(m.fillSpan(0, -50, 500) == 200);
    CHECK(m.fillSpan(7, 0, 10) == 0);
    CHECK(m.carveSpan(0, 150, 140) == 0);  // empty span
}

TEST_CASE("carveCircle removes exactly the pixels whose centres are inside", "[mask]") {
    Rng rng(42);
    for (int trial = 0; trial < 200; ++trial) {
        TerrainMask m(160, 120);
        for (int y = 0; y < 120; ++y) m.fillSpan(y, 0, 160);
        const Vec2 c{rng.uniform(-10.0f, 170.0f), rng.uniform(-10.0f, 130.0f)};
        const float r = rng.uniform(0.3f, 40.0f);

        int expected = 0;
        for (int y = 0; y < 120; ++y) {
            for (int x = 0; x < 160; ++x) expected += insideCircle(x, y, c, r) ? 1 : 0;
        }
        std::vector<Pixel> removed;
        const int carved = m.carveCircle(c, r, &removed);
        REQUIRE(carved == expected);
        REQUIRE(static_cast<int>(removed.size()) == carved);
        for (const Pixel p : removed) REQUIRE(insideCircle(p.x, p.y, c, r));
        REQUIRE(m.countSolid() == 160 * 120 - expected);
        // A second carve of the same circle finds nothing left.
        REQUIRE(m.carveCircle(c, r) == 0);
    }
}

TEST_CASE("fixed pixels survive carving and pixel clears", "[mask]") {
    TerrainMask m = flatGround(100, 50, 30, 5);
    const int fixedBefore = m.countFixed();
    CHECK(fixedBefore == 500);
    m.carveCircle({50.0f, 45.0f}, 30.0f);
    CHECK(m.countFixed() == fixedBefore);
    for (int x = 0; x < 100; ++x) CHECK(m.solid(x, 49));
    CHECK_FALSE(m.setSolid(10, 47, false));
    CHECK(m.solid(10, 47));
}

TEST_CASE("changes mark the touched 64x64 chunks dirty, once each", "[mask]") {
    TerrainMask m(256, 128);
    CHECK(m.chunkColumns() == 4);
    CHECK(m.chunkRows() == 2);
    CHECK(m.takeDirtyRegions().empty());

    m.fillCircle({64.0f, 64.0f}, 3.0f);  // straddles four chunks
    m.fillCircle({64.0f, 64.0f}, 2.0f);  // no new pixels: nothing new
    auto dirty = m.takeDirtyRegions();
    CHECK(dirty.size() == 4);
    CHECK(m.takeDirtyRegions().empty());

    m.setSolid(200, 10, true);
    dirty = m.takeDirtyRegions();
    REQUIRE(dirty.size() == 1);
    CHECK(dirty[0] == IRect{192, 0, 64, 64});

    // No-op edits don't dirty anything.
    m.carveCircle({20.0f, 100.0f}, 5.0f);
    CHECK(m.takeDirtyRegions().empty());
}

TEST_CASE("dirty margin widens the dirty area for neighbour-dependent shading", "[mask]") {
    TerrainMask m(128, 128, 4);
    m.setSolid(62, 30, true);  // within 4 px of the chunk boundary at x = 64
    const auto dirty = m.takeDirtyRegions();
    CHECK(dirty.size() == 2);

    TerrainMask edge(100, 70);  // partial chunks at the right and bottom
    edge.markAllDirty();
    auto all = edge.takeDirtyRegions();
    CHECK(all.size() == 4);
    const bool clipped = std::any_of(all.begin(), all.end(), [](IRect r) { return r == IRect{64, 64, 36, 6}; });
    CHECK(clipped);
}

TEST_CASE("hash changes with content and matches for equal masks", "[mask]") {
    TerrainMask a = flatGround(80, 40, 20);
    TerrainMask b = flatGround(80, 40, 20);
    CHECK(a.hash() == b.hash());
    b.carveCircle({40.0f, 20.0f}, 3.0f);
    CHECK(a.hash() != b.hash());
}
