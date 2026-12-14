// Two measurements:
//  1. Steady-state cost of ParticleSystem::update() per live particle at
//     several pool sizes (fountains keep the pool near capacity, so every
//     frame integrates, kills, spawns and evaluates curves).
//  2. Keyframe curve evaluation vs. the baked lookup table it is replaced by.
//
// Usage: particle_benchmark [frames]

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <stdexcept>
#include <string>
#include <vector>

#include "core/Curve.hpp"
#include "core/ParticleSystem.hpp"
#include "core/Presets.hpp"

using namespace fx;
using Clock = std::chrono::steady_clock;

namespace {

double millisSince(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

void benchSystem(std::size_t capacity, int frames) {
    ParticleSystem sys(capacity, 256);
    EmitterConfig stream = presets::fountain();
    // Enough emission to keep the pool full: capacity particles per ~1.6 s lifetime.
    stream.rate = static_cast<float>(capacity) / 1.2f / 8.0f;
    const StyleId id = sys.addStyle(stream);
    for (int i = 0; i < 8; ++i) sys.play(id, {100.0f * static_cast<float>(i), 600.0f});
    Rng rng(1);
    for (int i = 0; i < 120; ++i) sys.update(1.0 / 60.0, rng);  // warm up to steady state

    double particleFrames = 0;
    const auto start = Clock::now();
    for (int i = 0; i < frames; ++i) {
        sys.update(1.0 / 60.0, rng);
        particleFrames += static_cast<double>(sys.pool().size());
    }
    const double ms = millisSince(start);
    std::printf("capacity %7zu  avg live %8.0f  %8.3f ms/frame  %6.2f ns/particle\n", capacity,
                particleFrames / frames, ms / frames, ms * 1e6 / particleFrames);
}

float weight(float v) { return v; }
float weight(Color4 c) { return c.r + c.g + c.b + c.a; }

template <class T>
void benchTrack(const char* label, const KeyframeTrack<T>& track, int samples) {
    const BakedTrack<T> baked(track);
    std::vector<float> ts(4096);
    Rng rng(3);
    for (float& t : ts) t = rng.nextFloat();

    // Accumulate into a volatile so the loops can't be optimized away.
    volatile float sink = 0.0f;
    auto start = Clock::now();
    float acc = 0.0f;
    for (int i = 0; i < samples; ++i) acc += weight(track.evaluate(ts[static_cast<std::size_t>(i) & 4095]));
    const double exactMs = millisSince(start);
    sink = acc;

    start = Clock::now();
    acc = 0.0f;
    for (int i = 0; i < samples; ++i) acc += weight(baked.sample(ts[static_cast<std::size_t>(i) & 4095]));
    const double bakedMs = millisSince(start);
    sink = sink + acc;

    std::printf("%-17s exact %6.2f ns/eval   baked %6.2f ns/eval   x%.2f\n", label, exactMs * 1e6 / samples,
                bakedMs * 1e6 / samples, exactMs / bakedMs);
}

void benchCurves(int samples) {
    const Curve curve{{0.0f, 0.4f}, {0.1f, 0.9f}, {0.2f, 1.0f}, {0.4f, 0.8f},
                      {0.6f, 0.7f}, {0.8f, 0.4f}, {0.9f, 0.2f}, {1.0f, 0.0f}};
    benchTrack("curve (8 keys)", curve, samples);
    benchTrack("gradient (4 keys)", presets::explosion().colorOverLife, samples);
}

} // namespace

int main(int argc, char** argv) {
    try {
        const int frames = argc > 1 ? std::stoi(argv[1]) : 600;
        if (frames <= 0) throw std::invalid_argument("frames must be positive");
        std::printf("%d frames at 60 Hz per configuration\n", frames);
        for (std::size_t capacity : {1'000u, 10'000u, 100'000u, 500'000u}) benchSystem(capacity, frames);
        benchCurves(20'000'000);
        return EXIT_SUCCESS;
    } catch (const std::exception& e) {
        std::fprintf(stderr, "particle_benchmark: %s\n", e.what());
        return EXIT_FAILURE;
    }
}
