#include "core/DemoScene.hpp"

#include <catch2/catch_test_macros.hpp>

#include <vector>

using namespace sb;

namespace {

const ArtLibrary& art() {
    static const ArtLibrary library(16);
    return library;
}

DemoConfig smallConfig(std::uint64_t seed = 1) {
    DemoConfig cfg;
    cfg.spriteCount = 2000;
    cfg.seed = seed;
    return cfg;
}

Camera2D wholeWorld(const DemoScene& scene) {
    return Camera2D(scene.worldSize(), scene.worldSize() * 0.5f, 1.0f);
}

const FrameGeometry& build(SpriteBatcher& batcher, const DemoScene& scene, TextureMode mode) {
    batcher.begin(wholeWorld(scene));
    scene.emit(batcher, art(), mode);
    return batcher.end();
}

std::uint32_t batchesFor(const DemoScene& scene, SortMode sort, TextureMode textures) {
    BatcherConfig cfg;
    cfg.sortMode = sort;
    SpriteBatcher batcher(cfg);
    return build(batcher, scene, textures).stats.batches;
}

} // namespace

TEST_CASE("scene sizes follow the config") {
    DemoScene scene(smallConfig());
    CHECK(scene.spriteCount() == 2000);
    CHECK(scene.glowCount() == 500);
    CHECK(scene.tileCount() == 25 * 15);  // 3200x1800 world, 128 px tiles
    CHECK(scene.totalSprites() == 2000 + 500 + 375);

    scene.setSpriteCount(100);
    CHECK(scene.spriteCount() == 100);
    CHECK(scene.glowCount() == 25);
    scene.setSpriteCount(4000);
    CHECK(scene.glowCount() == 1000);
    CHECK_THROWS_AS(scene.setSpriteCount(DemoConfig::kMaxSprites + 1), std::invalid_argument);
}

TEST_CASE("bad configs and time steps are rejected") {
    DemoConfig cfg = smallConfig();
    cfg.tileSize = 0.0f;
    CHECK_THROWS_AS(DemoScene(cfg), std::invalid_argument);
    cfg = smallConfig();
    cfg.worldSize = {-1.0f, 10.0f};
    CHECK_THROWS_AS(DemoScene(cfg), std::invalid_argument);

    DemoScene scene(smallConfig());
    CHECK_THROWS_AS(scene.update(-0.1f), std::invalid_argument);
    scene.update(0.0f);
    CHECK(scene.elapsed() == 0.0f);
}

TEST_CASE("same seed and dt sequence give bit-identical vertex buffers") {
    DemoScene a(smallConfig(42));
    DemoScene b(smallConfig(42));
    DemoScene c(smallConfig(43));
    for (int i = 0; i < 120; ++i) {
        a.update(1.0f / 60.0f);
        b.update(1.0f / 60.0f);
        c.update(1.0f / 60.0f);
    }
    SpriteBatcher ba, bb, bc;
    const auto& ga = build(ba, a, TextureMode::Atlas);
    const auto& gb = build(bb, b, TextureMode::Atlas);
    const auto& gc = build(bc, c, TextureMode::Atlas);
    REQUIRE(ga.vertices.size() == gb.vertices.size());
    bool identical = true;
    bool differs = false;
    for (std::size_t i = 0; i < ga.vertices.size(); ++i) {
        identical = identical && ga.vertices[i].x == gb.vertices[i].x && ga.vertices[i].y == gb.vertices[i].y;
        differs = differs || ga.vertices[i].x != gc.vertices[i].x;
    }
    CHECK(identical);
    CHECK(differs);
}

TEST_CASE("sprites stay inside the world even with huge time steps") {
    DemoScene scene(smallConfig());
    for (const float dt : {0.5f, 3.0f, 100.0f}) {
        scene.update(dt);
    }
    BatcherConfig cfg;
    cfg.culling = false;
    SpriteBatcher batcher(cfg);
    const auto& frame = build(batcher, scene, TextureMode::Atlas);
    // The largest sprite (a glow) is under 160 px, so no corner may stray further.
    for (const Vertex& v : frame.vertices) {
        CHECK(v.x > -160.0f);
        CHECK(v.x < scene.worldSize().x + 160.0f);
        CHECK(v.y > -160.0f);
        CHECK(v.y < scene.worldSize().y + 160.0f);
    }
}

TEST_CASE("draw calls: what sorting and atlasing buy on the demo scene") {
    DemoScene scene(smallConfig());

    // Tiles (1) + five mover textures (5) + glows (1).
    CHECK(batchesFor(scene, SortMode::Texture, TextureMode::Separate) == 7);
    // One atlas: only the three blend modes remain as state changes.
    CHECK(batchesFor(scene, SortMode::Texture, TextureMode::Atlas) == 3);
    CHECK(batchesFor(scene, SortMode::Submission, TextureMode::Atlas) == 3);
    CHECK(batchesFor(scene, SortMode::BackToFront, TextureMode::Atlas) == 3);

    // Without an atlas, random shapes mean nearly every mover is a new draw call.
    const auto submission = batchesFor(scene, SortMode::Submission, TextureMode::Separate);
    const auto depthSorted = batchesFor(scene, SortMode::BackToFront, TextureMode::Separate);
    CHECK(submission > 1500);
    CHECK(depthSorted > 1500);
}

TEST_CASE("culling removes the parts of the scene the camera can't see") {
    DemoScene scene(smallConfig());
    SpriteBatcher batcher;
    // A camera looking at the top-left quarter of the world.
    batcher.begin(Camera2D({800.0f, 450.0f}, {400.0f, 225.0f}, 1.0f));
    scene.emit(batcher, art(), TextureMode::Atlas);
    const auto& frame = batcher.end();
    CHECK(frame.stats.submitted == scene.totalSprites());
    CHECK(frame.stats.culled > scene.totalSprites() / 2);
    CHECK(frame.stats.drawn + frame.stats.culled == frame.stats.submitted);
}
