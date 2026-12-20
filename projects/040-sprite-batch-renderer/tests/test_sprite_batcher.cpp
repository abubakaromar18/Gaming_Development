#include "core/SpriteBatcher.hpp"

#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <cmath>
#include <limits>
#include <numbers>
#include <vector>

using namespace sb;
using Catch::Approx;

namespace {

// A 100x100 camera centered on (50, 50) at zoom 1: screen == world.
Camera2D identityCamera() { return Camera2D({100.0f, 100.0f}, {50.0f, 50.0f}, 1.0f); }

Sprite spriteAt(float x, float y, TextureId tex, BlendMode blend = BlendMode::Alpha) {
    Sprite s;
    s.texture = tex;
    s.position = {x, y};
    s.size = {4.0f, 4.0f};
    s.blend = blend;
    return s;
}

void submitAll(SpriteBatcher& batcher, const std::vector<Sprite>& sprites) {
    batcher.begin(identityCamera());
    for (const Sprite& s : sprites) {
        batcher.submit(s);
    }
}

// Returns a copy so callers can pass a temporary sprite list without the
// result appearing to dangle; tests that care about buffer identity use
// submitAll() and end() directly.
FrameGeometry drawAll(SpriteBatcher& batcher, const std::vector<Sprite>& sprites) {
    submitAll(batcher, sprites);
    return batcher.end();
}

BatcherConfig withMode(SortMode mode) {
    BatcherConfig cfg;
    cfg.sortMode = mode;
    return cfg;
}

} // namespace

TEST_CASE("frame protocol errors are reported") {
    SpriteBatcher batcher;
    CHECK_THROWS_AS(batcher.submit(spriteAt(1, 1, 0)), std::logic_error);
    CHECK_THROWS_AS(batcher.end(), std::logic_error);
    batcher.begin(identityCamera());
    CHECK(batcher.inFrame());
    CHECK_THROWS_AS(batcher.begin(identityCamera()), std::logic_error);
    CHECK_THROWS_AS(batcher.setConfig({}), std::logic_error);
    batcher.end();
    CHECK_FALSE(batcher.inFrame());
}

TEST_CASE("invalid sprites and configs are rejected") {
    SpriteBatcher batcher;
    batcher.begin(identityCamera());
    CHECK_THROWS_AS(batcher.submit(spriteAt(1, 1, kInvalidTexture)), std::invalid_argument);
    Sprite nan = spriteAt(1, 1, 0);
    nan.position.x = std::numeric_limits<float>::quiet_NaN();
    CHECK_THROWS_AS(batcher.submit(nan), std::invalid_argument);
    Sprite inf = spriteAt(1, 1, 0);
    inf.rotation = std::numeric_limits<float>::infinity();
    CHECK_THROWS_AS(batcher.submit(inf), std::invalid_argument);
    CHECK(batcher.end().stats.submitted == 0);

    BatcherConfig bad;
    bad.maxSpritesPerBatch = 0;
    CHECK_THROWS_AS(SpriteBatcher(bad), std::invalid_argument);
    bad.maxSpritesPerBatch = BatcherConfig::kMaxSpritesPerBatchLimit + 1;
    CHECK_THROWS_AS(batcher.setConfig(bad), std::invalid_argument);
}

TEST_CASE("axis-aligned quad: corners, UVs and color") {
    SpriteBatcher batcher;
    Sprite s = spriteAt(10, 20, 0);
    s.size = {4, 6};
    s.origin = {0, 0};
    s.uv = {0.25f, 0.5f, 0.75f, 1.0f};
    s.color = {1, 2, 3, 4};
    const auto frame = drawAll(batcher, {s});
    REQUIRE(frame.vertices.size() == 4);
    const auto v = frame.vertices;
    CHECK(v[0].x == 10);  CHECK(v[0].y == 20);  // top-left
    CHECK(v[1].x == 14);  CHECK(v[1].y == 20);  // top-right
    CHECK(v[2].x == 14);  CHECK(v[2].y == 26);  // bottom-right
    CHECK(v[3].x == 10);  CHECK(v[3].y == 26);  // bottom-left
    CHECK(v[0].u == 0.25f);  CHECK(v[0].v == 0.5f);
    CHECK(v[2].u == 0.75f);  CHECK(v[2].v == 1.0f);
    for (const Vertex& vert : v) {
        CHECK(vert.color == Color{1, 2, 3, 4});
    }
}

TEST_CASE("rotation turns the quad about its pivot") {
    SpriteBatcher batcher;
    Sprite s = spriteAt(50, 50, 0);
    s.size = {10, 2};
    s.rotation = std::numbers::pi_v<float> / 2.0f;  // 90 degrees clockwise on a y-down screen
    const auto v = drawAll(batcher, {s}).vertices;
    // Local top-left (-5,-1) rotates to (1,-5).
    CHECK(v[0].x == Approx(51.0f));
    CHECK(v[0].y == Approx(45.0f));
    // Local bottom-right (5,1) rotates to (-1,5).
    CHECK(v[2].x == Approx(49.0f));
    CHECK(v[2].y == Approx(55.0f));
}

TEST_CASE("flips swap texture coordinates, not positions") {
    SpriteBatcher batcher;
    Sprite s = spriteAt(50, 50, 0);
    s.flipX = true;
    s.flipY = true;
    const auto v = drawAll(batcher, {s}).vertices;
    CHECK(v[0].u == 1.0f);
    CHECK(v[0].v == 1.0f);
    CHECK(v[2].u == 0.0f);
    CHECK(v[2].v == 0.0f);
    CHECK(v[0].x < v[2].x);
}

TEST_CASE("camera pan and zoom are baked into vertex positions") {
    SpriteBatcher batcher;
    Sprite s = spriteAt(10, 10, 0);
    s.origin = {0, 0};
    batcher.begin(Camera2D({200, 100}, {10, 10}, 2.0f));
    batcher.submit(s);
    const auto v = batcher.end().vertices;
    // The camera center lands in the middle of the viewport and size doubles.
    CHECK(v[0].x == 100);  CHECK(v[0].y == 50);
    CHECK(v[2].x == 108);  CHECK(v[2].y == 58);
}

TEST_CASE("consecutive sprites with the same state share one draw call") {
    SpriteBatcher batcher;
    const auto frame = drawAll(batcher, {spriteAt(10, 10, 3), spriteAt(20, 10, 3), spriteAt(30, 10, 3)});
    REQUIRE(frame.batches.size() == 1);
    CHECK(frame.batches[0].texture == 3);
    CHECK(frame.batches[0].spriteCount == 3);
    CHECK(frame.batches[0].indexCount() == 18);
}

TEST_CASE("interleaved textures: submission order breaks, texture sort merges") {
    std::vector<Sprite> sprites;
    for (int i = 0; i < 10; ++i) {
        sprites.push_back(spriteAt(5.0f + static_cast<float>(i) * 8.0f, 50, static_cast<TextureId>(i % 2)));
    }
    SpriteBatcher submission(withMode(SortMode::Submission));
    const auto a = drawAll(submission, sprites);
    CHECK(a.stats.batches == 10);
    CHECK(a.stats.breakCount(BatchBreak::Texture) == 9);

    SpriteBatcher byTexture(withMode(SortMode::Texture));
    const auto b = drawAll(byTexture, sprites);
    REQUIRE(b.stats.batches == 2);
    CHECK(b.batches[0].texture == 0);
    CHECK(b.batches[1].texture == 1);
    CHECK(b.batches[1].firstVertex == 20);
    SECTION("the stable sort keeps submission order inside a texture group") {
        // Texture 0 sprites were submitted at x = 5, 21, 37, ... left to right.
        CHECK(b.vertices[0].x < b.vertices[4].x);
        CHECK(b.vertices[4].x < b.vertices[8].x);
    }
}

TEST_CASE("a blend change breaks a batch even on the same texture") {
    SpriteBatcher batcher(withMode(SortMode::Submission));
    const auto frame = drawAll(batcher, {spriteAt(10, 10, 0, BlendMode::Alpha),
                                          spriteAt(20, 10, 0, BlendMode::Additive),
                                          spriteAt(30, 10, 0, BlendMode::Additive)});
    REQUIRE(frame.stats.batches == 2);
    CHECK(frame.stats.breakCount(BatchBreak::Blend) == 1);
    CHECK(frame.batches[1].blend == BlendMode::Additive);
    CHECK(frame.batches[1].spriteCount == 2);
}

TEST_CASE("a full batch splits on capacity") {
    BatcherConfig cfg;
    cfg.maxSpritesPerBatch = 4;
    SpriteBatcher batcher(cfg);
    std::vector<Sprite> sprites(10, spriteAt(50, 50, 1));
    const auto frame = drawAll(batcher, sprites);
    REQUIRE(frame.batches.size() == 3);
    CHECK(frame.batches[0].spriteCount == 4);
    CHECK(frame.batches[1].spriteCount == 4);
    CHECK(frame.batches[2].spriteCount == 2);
    CHECK(frame.batches[2].firstVertex == 32);
    CHECK(frame.stats.breakCount(BatchBreak::Capacity) == 2);
    CHECK(batcher.quadIndices().size() == 24);
}

TEST_CASE("the shared index buffer is two triangles per quad") {
    BatcherConfig cfg;
    cfg.maxSpritesPerBatch = 2;
    SpriteBatcher batcher(cfg);
    const std::vector<std::uint32_t> expected{0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4};
    CHECK(std::vector<std::uint32_t>(batcher.quadIndices().begin(), batcher.quadIndices().end()) == expected);
    cfg.maxSpritesPerBatch = 3;
    batcher.setConfig(cfg);
    CHECK(batcher.quadIndices().size() == 18);
}

TEST_CASE("layers win over texture grouping") {
    SpriteBatcher batcher(withMode(SortMode::Texture));
    Sprite top = spriteAt(10, 10, 0);
    top.layer = 5;
    Sprite bottom = spriteAt(20, 10, 9);
    bottom.layer = 1;
    const auto frame = drawAll(batcher, {top, bottom});
    REQUIRE(frame.batches.size() == 2);
    CHECK(frame.batches[0].texture == 9);  // lower layer first despite higher texture id
    CHECK(frame.batches[1].texture == 0);
}

TEST_CASE("back-to-front draws far sprites first regardless of submission order") {
    SpriteBatcher batcher(withMode(SortMode::BackToFront));
    Sprite near = spriteAt(10, 10, 0);
    near.depth = 0.1f;
    Sprite mid = spriteAt(20, 10, 0);
    mid.depth = 0.5f;
    Sprite far = spriteAt(30, 10, 0);
    far.depth = 0.9f;
    const auto v = drawAll(batcher, {near, far, mid}).vertices;
    CHECK(v[0].x == Approx(28.0f));   // far
    CHECK(v[4].x == Approx(18.0f));   // mid
    CHECK(v[8].x == Approx(8.0f));    // near
}

TEST_CASE("culling drops off-screen sprites before they cost a sort slot") {
    SpriteBatcher batcher;
    Sprite edge = spriteAt(101, 50, 0);  // spans x 99..103, so it touches the view
    // A thin vertical bar left of the view (x -4.5..-3.5) that reaches into it
    // only once rotated 90 degrees (x -9..1): culling must use rotated corners.
    Sprite rotated = spriteAt(-4, 50, 0);
    rotated.size = {1, 10};
    rotated.rotation = std::numbers::pi_v<float> / 2.0f;
    const auto frame = drawAll(batcher, {spriteAt(50, 50, 0), spriteAt(500, 50, 0), spriteAt(-50, -50, 0), edge, rotated});
    CHECK(frame.stats.submitted == 5);
    CHECK(frame.stats.culled == 2);
    CHECK(frame.stats.drawn == 3);
    CHECK(frame.vertices.size() == 12);

    BatcherConfig noCull;
    noCull.culling = false;
    batcher.setConfig(noCull);
    const auto all = drawAll(batcher, {spriteAt(50, 50, 0), spriteAt(500, 50, 0)});
    CHECK(all.stats.culled == 0);
    CHECK(all.stats.drawn == 2);
}

TEST_CASE("steady-state frames reuse their buffers") {
    SpriteBatcher batcher;
    std::vector<Sprite> sprites;
    for (int i = 0; i < 500; ++i) {
        sprites.push_back(spriteAt(static_cast<float>(i % 100), 50, static_cast<TextureId>(i % 7)));
    }
    submitAll(batcher, sprites);
    const Vertex* first = batcher.end().vertices.data();
    for (int frame = 0; frame < 5; ++frame) {
        submitAll(batcher, sprites);
        CHECK(batcher.end().vertices.data() == first);
    }
}

TEST_CASE("radix and std::stable_sort produce identical geometry") {
    std::vector<Sprite> sprites;
    for (int i = 0; i < 300; ++i) {
        Sprite s = spriteAt(static_cast<float>(i % 100), static_cast<float>(i % 37),
                            static_cast<TextureId>((i * 7) % 5),
                            static_cast<BlendMode>(i % 3));
        s.layer = static_cast<std::uint8_t>(i % 4);
        s.depth = static_cast<float>((i * 13) % 100) / 100.0f;
        sprites.push_back(s);
    }
    for (std::size_t m = 0; m < kSortModeCount; ++m) {
        BatcherConfig cfg = withMode(static_cast<SortMode>(m));
        SpriteBatcher radix(cfg);
        cfg.algorithm = SortAlgorithm::StdStable;
        SpriteBatcher stdSort(cfg);
        const auto a = drawAll(radix, sprites);
        const auto b = drawAll(stdSort, sprites);
        REQUIRE(a.vertices.size() == b.vertices.size());
        CHECK(a.batches.size() == b.batches.size());
        for (std::size_t i = 0; i < a.vertices.size(); ++i) {
            CHECK(a.vertices[i].x == b.vertices[i].x);
            CHECK(a.vertices[i].y == b.vertices[i].y);
        }
    }
}
