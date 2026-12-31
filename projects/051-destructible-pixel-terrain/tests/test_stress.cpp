#include <catch2/catch_test_macros.hpp>

#include "core/Collision.hpp"
#include "core/Islands.hpp"
#include "core/Painter.hpp"
#include "core/TerrainGen.hpp"
#include "core/World.hpp"

using namespace terrain;

// Hammers a generated map with hundreds of random explosions and paint
// strokes while worms are being thrown around, then checks the invariants
// that every other system relies on.
TEST_CASE("stress: hundreds of explosions keep the world consistent", "[stress]") {
    for (std::uint64_t seed : {101ULL, 202ULL, 303ULL}) {
        Rng gen(seed);
        // An unbounded island search, so the "nothing floats" check below is
        // exact; the default limit trades that for bounded cost per blast.
        WorldConfig config;
        config.islandSearchLimit = 640 * 360;
        World world(generateTerrain(GenParams{}, gen, Painter::kShadeDepth), config, seed);
        for (float x : {120.0f, 220.0f, 320.0f, 420.0f, 520.0f}) world.addWorm(x);
        const int fixedBefore = world.terrain().countFixed();
        Rng chaos(seed * 7);

        for (int tick = 0; tick < 3000; ++tick) {
            if (tick % 8 == 0) {
                const Vec2 c{chaos.uniform(0.0f, 640.0f), chaos.uniform(80.0f, 360.0f)};
                world.explode(c, chaos.uniform(6.0f, 30.0f), 10.0f, 200.0f);
            }
            if (tick % 50 == 0) world.paint({chaos.uniform(0.0f, 640.0f), chaos.uniform(0.0f, 200.0f)}, 5.0f);
            world.step(1.0f / 120.0f, {});
            world.takeEvents();

            for (const Worm& w : world.worms()) {
                if (w.drowned || !w.body.grounded) continue;
                REQUIRE_FALSE(circleOverlaps(world.terrain(), w.body.pos, w.body.radius));
            }
        }
        // Let all debris land, then everything solid must be anchored.
        for (int tick = 0; tick < 2400 && world.debris().size() > 0; ++tick) world.step(1.0f / 120.0f, {});
        REQUIRE(world.debris().size() == 0);
        REQUIRE(world.terrain().countFixed() == fixedBefore);
        IslandFinder finder;
        REQUIRE(finder.findAllFloating(world.terrain()).empty());
    }
}
