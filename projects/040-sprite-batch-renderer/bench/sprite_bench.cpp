// Headless benchmark: how many draw calls each sort mode and texture layout
// produces for the demo scene, and how long the CPU side of batching takes
// (transform + cull + sort + vertex build) with radix sort vs std::stable_sort.
//
//   sprite_bench            # 1k, 10k and 100k movers
//   sprite_bench 250000     # custom sprite counts

#include "core/ArtLibrary.hpp"
#include "core/Camera2D.hpp"
#include "core/DemoScene.hpp"
#include "core/SpriteBatcher.hpp"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <string>
#include <vector>

namespace {

using namespace sb;
using Clock = std::chrono::steady_clock;

constexpr int kWarmupFrames = 3;
constexpr int kTimedFrames = 15;

struct Case {
    SortMode sort;
    TextureMode textures;
};

constexpr Case kCases[] = {
    {SortMode::Submission, TextureMode::Separate},
    {SortMode::Texture, TextureMode::Separate},
    {SortMode::BackToFront, TextureMode::Separate},
    {SortMode::Submission, TextureMode::Atlas},
    {SortMode::Texture, TextureMode::Atlas},
    {SortMode::BackToFront, TextureMode::Atlas},
};

struct Result {
    std::uint32_t batches = 0;
    unsigned passes = 0;
    double medianMs = 0.0;
};

// Median over several frames: robust against a single scheduler hiccup.
Result measure(DemoScene& scene, const ArtLibrary& art, const Camera2D& camera, const Case& c,
               SortAlgorithm algorithm) {
    BatcherConfig cfg;
    cfg.sortMode = c.sort;
    cfg.algorithm = algorithm;
    cfg.culling = false;  // the camera sees the whole world anyway
    SpriteBatcher batcher(cfg);
    batcher.reserve(scene.totalSprites());

    std::vector<double> samples;
    Result result;
    for (int frame = 0; frame < kWarmupFrames + kTimedFrames; ++frame) {
        scene.update(1.0f / 60.0f);
        const auto t0 = Clock::now();
        batcher.begin(camera);
        scene.emit(batcher, art, c.textures);
        const FrameGeometry& geo = batcher.end();
        const auto t1 = Clock::now();
        if (frame >= kWarmupFrames) {
            samples.push_back(std::chrono::duration<double, std::milli>(t1 - t0).count());
        }
        result.batches = geo.stats.batches;
        result.passes = geo.stats.sortPasses;
    }
    std::sort(samples.begin(), samples.end());
    result.medianMs = samples[samples.size() / 2];
    return result;
}

void runFor(std::uint32_t sprites, const ArtLibrary& art) {
    DemoConfig cfg;
    cfg.spriteCount = sprites;
    DemoScene scene(cfg);
    const Camera2D camera(scene.worldSize(), scene.worldSize() * 0.5f, 1.0f);

    std::printf("\n%u movers, %zu sprites per frame\n\n", sprites, scene.totalSprites());
    std::printf("| sort mode     | textures | draw calls | radix passes | radix ms | std::stable_sort ms |\n");
    std::printf("|---------------|----------|-----------:|-------------:|---------:|--------------------:|\n");
    for (const Case& c : kCases) {
        const Result radix = measure(scene, art, camera, c, SortAlgorithm::Radix);
        const Result stdSort = measure(scene, art, camera, c, SortAlgorithm::StdStable);
        std::printf("| %-13s | %-8s | %10u | %12u | %8.2f | %19.2f |\n",
                    std::string(toString(c.sort)).c_str(), std::string(toString(c.textures)).c_str(),
                    radix.batches, radix.passes, radix.medianMs, stdSort.medianMs);
    }
}

} // namespace

int main(int argc, char* argv[]) {
    try {
        std::vector<std::uint32_t> counts;
        for (int i = 1; i < argc; ++i) {
            char* end = nullptr;
            const unsigned long value = std::strtoul(argv[i], &end, 10);
            if (end == argv[i] || *end != '\0' || value > DemoConfig::kMaxSprites) {
                std::fprintf(stderr, "usage: sprite_bench [sprite-count...] (each <= %u)\n",
                             DemoConfig::kMaxSprites);
                return EXIT_FAILURE;
            }
            counts.push_back(static_cast<std::uint32_t>(value));
        }
        if (counts.empty()) {
            counts = {1'000, 10'000, 100'000};
        }
        const ArtLibrary art(64);
        for (const std::uint32_t n : counts) {
            runFor(n, art);
        }
        return EXIT_SUCCESS;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "sprite_bench: %s\n", e.what());
        return EXIT_FAILURE;
    }
}
