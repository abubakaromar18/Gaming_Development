// Measures the hot paths of destructible terrain and compares the word-packed
// bitmask operations with straightforward per-pixel versions.
//
// usage: terrain_benchmark [scale]   (scale multiplies every iteration count)

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "core/Collision.hpp"
#include "core/Islands.hpp"
#include "core/Painter.hpp"
#include "core/TerrainGen.hpp"
#include "core/World.hpp"

using namespace terrain;

namespace {

using Clock = std::chrono::steady_clock;

volatile long long gSink = 0;  // keeps results observable so loops aren't optimised away

double secondsSince(Clock::time_point start) {
    return std::chrono::duration<double>(Clock::now() - start).count();
}

void fillAll(TerrainMask& m) {
    for (int y = 0; y < m.height(); ++y) m.fillSpan(y, 0, m.width());
}

// Per-pixel reference: test every pixel in the bounding box.
int naiveCarve(TerrainMask& m, Vec2 c, float r) {
    const IRect b = intersect(circleBounds(c, r), {0, 0, m.width(), m.height()});
    int n = 0;
    for (int y = b.y; y < b.bottom(); ++y) {
        for (int x = b.x; x < b.right(); ++x) {
            const float dx = static_cast<float>(x) + 0.5f - c.x;
            const float dy = static_cast<float>(y) + 0.5f - c.y;
            if (dx * dx + dy * dy <= r * r && m.setSolid(x, y, false)) ++n;
        }
    }
    return n;
}

int naiveCount(const TerrainMask& m, Vec2 c, float r) {
    const IRect b = intersect(circleBounds(c, r), {0, 0, m.width(), m.height()});
    int n = 0;
    for (int y = b.y; y < b.bottom(); ++y) {
        for (int x = b.x; x < b.right(); ++x) {
            const float dx = static_cast<float>(x) + 0.5f - c.x;
            const float dy = static_cast<float>(y) + 0.5f - c.y;
            if (dx * dx + dy * dy <= r * r && m.solid(x, y)) ++n;
        }
    }
    return n;
}

std::vector<Vec2> randomPoints(Rng& rng, int n, float w, float h) {
    std::vector<Vec2> pts;
    pts.reserve(static_cast<std::size_t>(n));
    for (int i = 0; i < n; ++i) pts.push_back({rng.uniform(0.0f, w), rng.uniform(0.0f, h)});
    return pts;
}

void benchCarve(int scale) {
    constexpr int kW = 2048, kH = 1024;
    constexpr float kRadius = 24.0f;
    const int carves = 20000 * scale;
    Rng rng(1);
    const std::vector<Vec2> centres = randomPoints(rng, carves, kW, kH);

    auto run = [&](auto&& carve) {
        TerrainMask m(kW, kH);
        double total = 0.0;
        long long pixels = 0;
        for (int i = 0; i < carves; ++i) {
            if (i % 500 == 0) fillAll(m);  // refill outside the timed region
            const auto t0 = Clock::now();
            pixels += carve(m, centres[static_cast<std::size_t>(i)]);
            total += secondsSince(t0);
        }
        gSink = gSink + pixels;
        return std::make_pair(total, pixels);
    };
    const auto [fastT, fastPx] = run([&](TerrainMask& m, Vec2 c) { return m.carveCircle(c, kRadius); });
    const auto [slowT, slowPx] = run([&](TerrainMask& m, Vec2 c) { return naiveCarve(m, c, kRadius); });
    std::printf("carve r=%.0f on %dx%d, %d craters\n", static_cast<double>(kRadius), kW, kH, carves);
    std::printf("  word spans : %8.2f us/crater  %8.1f Mpx/s\n", fastT / carves * 1e6, static_cast<double>(fastPx) / fastT / 1e6);
    std::printf("  per pixel  : %8.2f us/crater  %8.1f Mpx/s   (%.1fx slower, same %s pixels)\n", slowT / carves * 1e6,
                static_cast<double>(slowPx) / slowT / 1e6, slowT / fastT, fastPx == slowPx ? "removed" : "MISMATCH:");
}

void benchOverlap(int scale) {
    Rng rng(2);
    GenParams p;
    p.width = 2048;
    p.height = 1024;
    const TerrainMask m = generateTerrain(p, rng);
    const int queries = 500000 * scale;
    const std::vector<Vec2> pts = randomPoints(rng, queries, 2048.0f, 1024.0f);

    long long a = 0, b = 0;
    auto t0 = Clock::now();
    for (const Vec2 c : pts) a += countSolidInCircle(m, c, 6.0f);
    const double fast = secondsSince(t0);
    t0 = Clock::now();
    for (const Vec2 c : pts) b += naiveCount(m, c, 6.0f);
    const double slow = secondsSince(t0);
    t0 = Clock::now();
    long long hits = 0;
    for (const Vec2 c : pts) hits += circleOverlaps(m, c, 6.0f) ? 1 : 0;
    const double early = secondsSince(t0);
    gSink = gSink + a + b + hits;
    std::printf("circle queries r=6, %d queries\n", queries);
    std::printf("  count (popcount) : %6.1f ns/query\n", fast / queries * 1e9);
    std::printf("  count (per pixel): %6.1f ns/query   (%.1fx slower, results %s)\n", slow / queries * 1e9, slow / fast,
                a == b ? "match" : "MISMATCH");
    std::printf("  overlaps (early) : %6.1f ns/query\n", early / queries * 1e9);
}

void benchRaycast(int scale) {
    Rng rng(3);
    GenParams p;
    p.width = 2048;
    p.height = 1024;
    const TerrainMask m = generateTerrain(p, rng);
    const int rays = 200000 * scale;
    long long hits = 0;
    double travelled = 0.0;
    const auto t0 = Clock::now();
    for (int i = 0; i < rays; ++i) {
        const Vec2 o{rng.uniform(0.0f, 2048.0f), rng.uniform(0.0f, 300.0f)};
        const float a = rng.uniform(0.2f, 2.9f);
        const RayHit h = raycast(m, o, {std::cos(a), std::sin(a)}, 1500.0f);
        hits += h.hit ? 1 : 0;
        travelled += static_cast<double>(h.hit ? h.distance : 1500.0f);
    }
    const double t = secondsSince(t0);
    gSink = gSink + hits;
    std::printf("raycast, %d rays (avg %.0f px each)\n", rays, travelled / rays);
    std::printf("  grid traversal : %6.1f ns/ray, %.0f Mcells/s\n", t / rays * 1e9, travelled / t / 1e6);
}

void benchIslands(int scale) {
    Rng rng(4);
    GenParams p;
    p.width = 2048;
    p.height = 1024;
    TerrainMask m = generateTerrain(p, rng);
    const int blasts = 400 * scale;
    IslandFinder bounded, full;
    double boundedT = 0.0, fullT = 0.0;
    std::size_t visited = 0, found = 0;
    for (int i = 0; i < blasts; ++i) {
        const Vec2 c{rng.uniform(0.0f, 2048.0f), rng.uniform(300.0f, 1000.0f)};
        const float r = rng.uniform(10.0f, 30.0f);
        m.carveCircle(c, r);
        auto t0 = Clock::now();
        const auto islands = bounded.findFloating(m, circleBounds(c, r + 2.0f), 8000);
        boundedT += secondsSince(t0);
        visited += bounded.lastVisited();
        found += islands.size();
        if (i % 20 == 0) {
            t0 = Clock::now();
            gSink = gSink + static_cast<long long>(full.findAllFloating(m).size());
            fullT += secondsSince(t0);
        }
        removeIslands(m, islands);
    }
    std::printf("island search after each of %d blasts on 2048x1024 (%zu islands dropped)\n", blasts, found);
    std::printf("  bounded (limit 8000): %8.1f us/blast, %zu px visited/blast\n", boundedT / blasts * 1e6, visited / static_cast<std::size_t>(blasts));
    std::printf("  whole map           : %8.1f us/search\n", fullT / ((blasts + 19) / 20) * 1e6);
}

void benchWorld(int scale) {
    Rng gen(5);
    World world(generateTerrain(GenParams{}, gen, Painter::kShadeDepth), WorldConfig{}, 5);
    for (float x : {120.0f, 220.0f, 320.0f, 420.0f, 520.0f}) world.addWorm(x);
    const Painter painter(5);
    std::vector<Rgba> staging(TerrainMask::kChunkSize * TerrainMask::kChunkSize);
    world.terrain().takeDirtyRegions();

    Rng chaos(6);
    const int ticks = 6000 * scale;
    double worst = 0.0, total = 0.0, paintT = 0.0;
    std::size_t chunks = 0, peakDebris = 0;
    for (int tick = 0; tick < ticks; ++tick) {
        const auto t0 = Clock::now();
        if (tick % 8 == 0) world.explode({chaos.uniform(0.0f, 640.0f), chaos.uniform(100.0f, 360.0f)}, chaos.uniform(8.0f, 28.0f), 5.0f, 150.0f);
        world.step(1.0f / 120.0f, {});
        world.takeEvents();
        const double dt = secondsSince(t0);
        total += dt;
        worst = std::max(worst, dt);
        peakDebris = std::max(peakDebris, world.debris().size());

        // What the renderer does each frame: recolour only the dirty chunks.
        const auto p0 = Clock::now();
        for (const IRect r : world.terrain().takeDirtyRegions()) {
            painter.paintRegion(world.terrain(), r, staging);
            ++chunks;
        }
        paintT += secondsSince(p0);
    }
    std::printf("full world 640x360, explosion every 8 ticks, %d ticks @120 Hz\n", ticks);
    std::printf("  simulate : %6.3f ms/tick avg, %6.3f ms worst, peak %zu debris grains\n", total / ticks * 1e3, worst * 1e3, peakDebris);
    std::printf("  repaint  : %6.3f ms/tick, %.2f dirty chunks/tick (of %d)\n", paintT / ticks * 1e3,
                static_cast<double>(chunks) / ticks, world.terrain().chunkColumns() * world.terrain().chunkRows());
}

} // namespace

int main(int argc, char** argv) {
    int scale = 1;
    if (argc > 1) {
        scale = std::atoi(argv[1]);
        if (scale < 1 || scale > 100) {
            std::fprintf(stderr, "usage: terrain_benchmark [scale 1..100]\n");
            return EXIT_FAILURE;
        }
    }
    benchCarve(scale);
    benchOverlap(scale);
    benchRaycast(scale);
    benchIslands(scale);
    benchWorld(scale);
    return EXIT_SUCCESS;
}
