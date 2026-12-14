#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_floating_point.hpp>

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>

#include "core/ParticleSystem.hpp"
#include "core/Presets.hpp"

using namespace fx;
using Catch::Matchers::WithinAbs;

namespace {

// One deterministic particle: no spread, fixed speed and lifetime.
EmitterConfig single(float speed, float lifetime) {
    EmitterConfig c;
    c.name = "single";
    c.duration = 0.5;
    c.bursts = {{.time = 0.0, .minCount = 1, .maxCount = 1}};
    c.angle = 0.0f;  // +x
    c.speed = Range::fixed(speed);
    c.lifetime = Range::fixed(lifetime);
    c.startSize = Range::fixed(10.0f);
    return c;
}

void runFor(ParticleSystem& sys, Rng& rng, double seconds, double dt) {
    const auto steps = static_cast<int>(std::lround(seconds / dt));
    for (int i = 0; i < steps; ++i) sys.update(dt, rng);
}

} // namespace

TEST_CASE("a particle moves at its speed and dies at the end of its lifetime") {
    ParticleSystem sys(16);
    const StyleId s = sys.addStyle(single(100.0f, 1.0f));
    Rng rng(1);
    sys.play(s, {10.0f, 20.0f});
    runFor(sys, rng, 0.5, 0.01);
    REQUIRE(sys.pool().size() == 1);
    // Born at the start of the first step, so it has lived the full 0.5 s.
    CHECK_THAT(sys.pool().columns().x[0], WithinAbs(60.0, 1e-3));
    CHECK_THAT(sys.pool().columns().y[0], WithinAbs(20.0, 1e-3));
    runFor(sys, rng, 0.49, 0.01);
    CHECK(sys.pool().size() == 1);
    runFor(sys, rng, 0.02, 0.01);
    CHECK(sys.pool().empty());
}

TEST_CASE("gravity accelerates and drag slows particles") {
    EmitterConfig falling = single(0.0f, 5.0f);
    falling.gravity = {0.0f, 100.0f};
    EmitterConfig dragged = single(100.0f, 5.0f);
    dragged.drag = 2.0f;

    ParticleSystem sys(16);
    sys.addStyle(falling);
    sys.addStyle(dragged);
    Rng rng(1);
    sys.play(StyleId{0}, {});
    sys.play(StyleId{1}, {});
    runFor(sys, rng, 1.0, 1.0 / 240.0);

    const auto c = sys.pool().columns();
    REQUIRE(c.x.size() == 2);
    for (std::size_t i = 0; i < 2; ++i) {
        if (c.style[i] == 0) {
            CHECK_THAT(c.vy[i], WithinAbs(100.0, 1e-2));       // v = g t
            CHECK_THAT(c.y[i], WithinAbs(50.0, 0.5));          // y ~ g t^2 / 2
        } else {
            CHECK_THAT(c.vx[i], WithinAbs(100.0 * std::exp(-2.0), 0.05));  // v = v0 e^(-k t)
        }
    }
}

TEST_CASE("size and color follow their over-lifetime curves") {
    EmitterConfig cfg = single(0.0f, 2.0f);
    cfg.sizeOverLife = Curve{{0.0f, 1.0f}, {1.0f, 0.0f}};
    cfg.colorOverLife = Gradient{{0.0f, Color4{1, 1, 1, 1}}, {1.0f, Color4{1, 0, 0, 0}}};
    ParticleSystem sys(4);
    sys.play(sys.addStyle(cfg), {});
    Rng rng(1);
    runFor(sys, rng, 0.5, 0.05);  // t = 0.25
    const auto c = sys.pool().columns();
    CHECK_THAT(c.size[0], WithinAbs(7.5, 1e-3));
    CHECK_THAT(c.color[0].g, WithinAbs(0.75, 1e-3));
    CHECK_THAT(c.color[0].a, WithinAbs(0.75, 1e-3));
}

TEST_CASE("a moving emitter leaves an evenly spaced trail") {
    EmitterConfig trail;
    trail.name = "trail";
    trail.duration = 10.0;
    trail.rate = 8.0f;  // period 0.125 s is exact in binary floating point
    trail.speed = Range::fixed(0.0f);
    trail.lifetime = Range::fixed(5.0f);
    ParticleSystem sys(64);
    Rng rng(1);
    const EmitterHandle h = sys.play(sys.addStyle(trail), {0.0f, 0.0f});
    REQUIRE(sys.moveTo(h, {100.0f, 0.0f}));
    sys.update(1.0, rng);  // one long frame: emitter swept 0 -> 100

    std::vector<float> xs(sys.pool().columns().x.begin(), sys.pool().columns().x.end());
    std::sort(xs.begin(), xs.end());
    REQUIRE(xs.size() == 8);
    for (std::size_t i = 0; i < xs.size(); ++i) CHECK_THAT(xs[i], WithinAbs(12.5 * static_cast<double>(i), 1e-3));
}

TEST_CASE("sub-step pre-aging makes the simulation frame-rate independent") {
    // A fountain run at 30 Hz and 240 Hz should agree on how many particles
    // are alive and where the stream's center of mass is.
    auto measure = [](double dt) {
        ParticleSystem sys(4096);
        Rng rng(5);
        sys.play(sys.addStyle(presets::fountain()), {400.0f, 500.0f});
        runFor(sys, rng, 3.0, dt);
        double sumY = 0;
        for (float y : sys.pool().columns().y) sumY += y;
        return std::pair{sys.pool().size(), sumY / static_cast<double>(sys.pool().size())};
    };
    const auto [count30, meanY30] = measure(1.0 / 30.0);
    const auto [count240, meanY240] = measure(1.0 / 240.0);
    CHECK(std::abs(static_cast<double>(count30) - static_cast<double>(count240)) <= 0.02 * static_cast<double>(count240));
    CHECK_THAT(meanY30, WithinAbs(meanY240, 8.0));
}

TEST_CASE("same seed and dt sequence reproduce identical particles") {
    auto runOnce = [](std::uint64_t seed) {
        ParticleSystem sys(2048);
        std::vector<StyleId> ids;
        for (const EmitterConfig& c : presets::all()) ids.push_back(sys.addStyle(c));
        Rng rng(seed);
        for (int frame = 0; frame < 240; ++frame) {
            if (frame % 30 == 0) sys.play(ids[static_cast<std::size_t>(frame / 30) % ids.size()], {300.0f, 300.0f});
            sys.update(frame % 3 == 0 ? 1.0 / 30.0 : 1.0 / 90.0, rng);
        }
        return sys.stateHash();
    };
    CHECK(runOnce(11) == runOnce(11));
    CHECK(runOnce(11) != runOnce(12));
}

TEST_CASE("non-looping emitters release their slot; handles then go stale") {
    ParticleSystem sys(256, 2);
    const StyleId boom = sys.addStyle(presets::sparks());
    Rng rng(1);
    const EmitterHandle a = sys.play(boom, {});
    const EmitterHandle b = sys.play(boom, {});
    CHECK(a.valid());
    CHECK(b.valid());
    CHECK_FALSE(sys.play(boom, {}).valid());  // both slots busy
    CHECK(sys.stats().emittersRejected == 1);

    runFor(sys, rng, 0.5, 0.1);  // sparks last 0.3 s
    CHECK_FALSE(sys.isPlaying(a));
    CHECK(sys.stats().activeEmitters == 0);
    CHECK(sys.pool().size() > 0);  // their particles outlive them

    const EmitterHandle c = sys.play(boom, {});
    CHECK(c.index == b.index);  // LIFO free list reuses the most recent slot
    CHECK_FALSE(sys.moveTo(b, {1, 1}));  // old handle no longer reaches the new emitter
    CHECK_FALSE(sys.stop(b));
    CHECK(sys.isPlaying(c));
}

TEST_CASE("stop() frees a looping emitter but leaves its particles") {
    ParticleSystem sys(1024);
    Rng rng(3);
    const EmitterHandle h = sys.play(sys.addStyle(presets::fire()), {});
    runFor(sys, rng, 0.5, 1.0 / 60.0);
    const std::size_t alive = sys.pool().size();
    CHECK(alive > 0);
    CHECK(sys.stop(h));
    CHECK_FALSE(sys.isPlaying(h));
    sys.update(1.0 / 60.0, rng);
    CHECK(sys.pool().size() <= alive);  // nothing new is born
    CHECK(sys.stats().activeEmitters == 0);
}

TEST_CASE("pool saturation drops particles without breaking the simulation") {
    ParticleSystem sys(500);
    const StyleId boom = sys.addStyle(presets::explosion());
    Rng rng(8);
    for (int i = 0; i < 10; ++i) sys.play(boom, {static_cast<float>(i) * 10.0f, 0.0f});
    sys.update(1.0 / 60.0, rng);
    const ParticleStats s = sys.stats();
    CHECK(s.alive == 500);
    CHECK(s.highWater == 500);
    CHECK(s.dropped > 0);
    CHECK(s.spawned == 500);
    runFor(sys, rng, 2.0, 1.0 / 60.0);
    CHECK(sys.pool().empty());  // everything burns out
}

TEST_CASE("clear() removes particles and emitters but keeps styles") {
    ParticleSystem sys(256);
    const StyleId s = sys.addStyle(presets::fountain());
    Rng rng(1);
    const EmitterHandle h = sys.play(s, {});
    runFor(sys, rng, 0.2, 0.05);
    sys.clear();
    CHECK(sys.pool().empty());
    CHECK_FALSE(sys.isPlaying(h));
    CHECK(sys.styleCount() == 1);
    CHECK(sys.play(s, {}).valid());
}

TEST_CASE("system rejects bad input") {
    CHECK_THROWS_AS(ParticleSystem(0), std::invalid_argument);
    CHECK_THROWS_AS(ParticleSystem(10, 0), std::invalid_argument);
    ParticleSystem sys(10);
    Rng rng(1);
    CHECK_THROWS_AS(sys.update(-0.1, rng), std::invalid_argument);
    CHECK_THROWS_AS(sys.update(NAN, rng), std::invalid_argument);
    CHECK_THROWS_AS(sys.play(StyleId{3}, {}), std::out_of_range);
    EmitterConfig bad;
    bad.duration = -1.0;
    bad.rate = 1.0f;
    CHECK_THROWS_AS(sys.addStyle(bad), std::invalid_argument);
    CHECK(sys.styleCount() == 0);
    for (std::size_t i = 0; i < ParticleSystem::kMaxStyles; ++i) sys.addStyle(presets::sparks());
    CHECK_THROWS_AS(sys.addStyle(presets::sparks()), std::length_error);
}
