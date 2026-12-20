// Stress test: 200k random sprites through the full pipeline, checked against
// an independent model of what the batch list must look like.

#include "core/Rng.hpp"
#include "core/SpriteBatcher.hpp"

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <numeric>
#include <vector>

using namespace sb;

TEST_CASE("200k sprites: batches match an independent model in every sort mode") {
    constexpr std::size_t kCount = 200'000;
    constexpr std::uint32_t kCapacity = 16384;
    Rng rng(2024);

    std::vector<Sprite> sprites(kCount);
    for (Sprite& s : sprites) {
        s.texture = static_cast<TextureId>(rng.below(8));
        s.blend = static_cast<BlendMode>(rng.below(3));
        s.layer = static_cast<std::uint8_t>(rng.below(4));
        s.depth = rng.uniform();
        s.position = {rng.range(0.0f, 1000.0f), rng.range(0.0f, 1000.0f)};
        s.size = {8.0f, 8.0f};
        s.rotation = rng.range(-3.0f, 3.0f);
    }
    const Camera2D camera({1000.0f, 1000.0f}, {500.0f, 500.0f}, 1.0f);

    for (std::size_t m = 0; m < kSortModeCount; ++m) {
        const auto mode = static_cast<SortMode>(m);
        BatcherConfig cfg;
        cfg.sortMode = mode;
        cfg.maxSpritesPerBatch = kCapacity;
        SpriteBatcher batcher(cfg);
        batcher.begin(camera);
        for (const Sprite& s : sprites) {
            batcher.submit(s);
        }
        const FrameGeometry& frame = batcher.end();
        REQUIRE(frame.stats.drawn == kCount);  // everything is on screen

        // Model: stable-sort by key, then split runs on (texture, blend) or capacity.
        std::vector<std::uint32_t> order(kCount);
        std::iota(order.begin(), order.end(), std::uint32_t{0});
        std::vector<std::uint64_t> keys(kCount);
        for (std::size_t i = 0; i < kCount; ++i) {
            keys[i] = makeSortKey(mode, sprites[i].layer, sprites[i].depth, sprites[i].blend, sprites[i].texture);
        }
        std::stable_sort(order.begin(), order.end(), [&](auto a, auto b) { return keys[a] < keys[b]; });

        std::vector<Batch> expected;
        for (std::uint32_t pos = 0; pos < kCount; ++pos) {
            const Sprite& s = sprites[order[pos]];
            if (expected.empty() || expected.back().texture != s.texture || expected.back().blend != s.blend ||
                expected.back().spriteCount == kCapacity) {
                expected.push_back({s.texture, s.blend, pos * 4, 0});
            }
            ++expected.back().spriteCount;
        }

        REQUIRE(frame.batches.size() == expected.size());
        std::uint32_t covered = 0;
        for (std::size_t i = 0; i < expected.size(); ++i) {
            const Batch& got = frame.batches[i];
            CHECK(got.texture == expected[i].texture);
            CHECK(got.blend == expected[i].blend);
            CHECK(got.firstVertex == expected[i].firstVertex);
            CHECK(got.spriteCount == expected[i].spriteCount);
            CHECK(got.spriteCount <= kCapacity);
            covered += got.spriteCount;
        }
        CHECK(covered == kCount);

        const auto& b = frame.stats.breaks;
        CHECK(b[0] + b[1] + b[2] + 1 == frame.stats.batches);
    }
}

TEST_CASE("grouping by texture collapses 200k sprites to a handful of draw calls") {
    constexpr std::size_t kCount = 200'000;
    Rng rng(99);
    BatcherConfig cfg;
    cfg.sortMode = SortMode::Texture;
    SpriteBatcher batcher(cfg);
    batcher.begin(Camera2D({1000.0f, 1000.0f}, {500.0f, 500.0f}, 1.0f));
    for (std::size_t i = 0; i < kCount; ++i) {
        Sprite s;
        s.texture = static_cast<TextureId>(rng.below(4));
        s.position = {rng.range(0.0f, 1000.0f), rng.range(0.0f, 1000.0f)};
        s.size = {4.0f, 4.0f};
        batcher.submit(s);
    }
    const FrameGeometry& frame = batcher.end();
    // Four textures of ~50k sprites each, split at 16384 per batch: 4 x ceil(50k/16384) = 16.
    CHECK(frame.stats.batches <= 4 * 4);
    CHECK(frame.stats.breakCount(BatchBreak::Texture) == 3);
    CHECK(frame.stats.sortPasses == 1);  // only the texture byte varies
}
