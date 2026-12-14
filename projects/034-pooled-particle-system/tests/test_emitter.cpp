#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_floating_point.hpp>

#include <vector>

#include "core/Emitter.hpp"

using namespace fx;
using Catch::Matchers::WithinAbs;

namespace {

// Runs an emitter for `steps` steps of `dt` and returns each spawn's absolute
// birth time (step start + offset).
std::vector<double> run(const EmitterConfig& cfg, double dt, int steps, EmitterState& state, std::uint64_t seed = 1) {
    Rng rng(seed);
    std::vector<double> births;
    for (int s = 0; s < steps; ++s) {
        const double start = s * dt;
        state.advance(cfg, dt, rng, [&](double offset) {
            REQUIRE(offset >= 0.0);
            REQUIRE(offset < dt);
            births.push_back(start + offset);
        });
    }
    return births;
}

EmitterConfig rateOnly(float rate, double duration, bool looping) {
    EmitterConfig c;
    c.rate = rate;
    c.duration = duration;
    c.looping = looping;
    return c;
}

} // namespace

TEST_CASE("rate emission count does not depend on frame rate") {
    // 37.5/s for one second: births at k/37.5, the 38th at 0.9867 s.
    const EmitterConfig cfg = rateOnly(37.5f, 1.0, false);
    for (int hz : {30, 60, 144, 240, 1000}) {
        INFO(hz << " Hz");
        EmitterState state;
        const auto births = run(cfg, 1.0 / hz, hz + 5, state);
        CHECK(births.size() == 38);
        CHECK(state.finished());
    }
    EmitterState once;
    CHECK(run(cfg, 1.0, 1, once).size() == 38);  // one giant step
}

TEST_CASE("rate emission births are evenly spaced across frame boundaries") {
    const EmitterConfig cfg = rateOnly(100.0f, 10.0, false);
    EmitterState state;
    const auto births = run(cfg, 1.0 / 60.0, 60, state);
    REQUIRE(births.size() == 100);
    for (std::size_t i = 0; i < births.size(); ++i) CHECK_THAT(births[i], WithinAbs(static_cast<double>(i) / 100.0, 1e-9));
}

TEST_CASE("a burst at time zero fires on the very first update") {
    EmitterConfig cfg;
    cfg.duration = 0.5;
    cfg.bursts = {{.time = 0.0, .minCount = 12, .maxCount = 12}};
    EmitterState state;
    Rng rng(1);
    int count = 0;
    state.advance(cfg, 1.0 / 60.0, rng, [&](double offset) {
        CHECK(offset == 0.0);
        ++count;
    });
    CHECK(count == 12);
    CHECK_FALSE(state.finished());
}

TEST_CASE("burst count is sampled within its range") {
    EmitterConfig cfg;
    cfg.duration = 0.1;
    cfg.looping = true;
    cfg.bursts = {{.time = 0.0, .minCount = 3, .maxCount = 6}};
    EmitterState state;
    Rng rng(99);
    bool sawMin = false, sawMax = false;
    for (int loop = 0; loop < 200; ++loop) {
        int n = 0;
        state.advance(cfg, 0.1, rng, [&](double) { ++n; });
        REQUIRE(n >= 3);
        REQUIRE(n <= 6);
        sawMin |= n == 3;
        sawMax |= n == 6;
    }
    CHECK(sawMin);
    CHECK(sawMax);
}

TEST_CASE("repeating bursts fire at time + k * interval") {
    EmitterConfig cfg;
    cfg.duration = 1.0;
    cfg.bursts = {{.time = 0.1, .minCount = 2, .maxCount = 2, .cycles = 3, .interval = 0.25}};
    EmitterState state;
    const auto births = run(cfg, 1.0 / 60.0, 70, state);
    REQUIRE(births.size() == 6);
    CHECK_THAT(births[0], WithinAbs(0.10, 1e-9));
    CHECK_THAT(births[2], WithinAbs(0.35, 1e-9));
    CHECK_THAT(births[4], WithinAbs(0.60, 1e-9));
    CHECK(state.finished());
}

TEST_CASE("looping emitter re-arms its bursts every cycle, even inside one long step") {
    EmitterConfig cfg;
    cfg.duration = 0.25;
    cfg.looping = true;
    cfg.bursts = {{.time = 0.05, .minCount = 1, .maxCount = 1}};
    EmitterState state;
    const auto births = run(cfg, 1.0, 1, state);  // four cycles in a single step
    REQUIRE(births.size() == 4);
    for (std::size_t i = 0; i < births.size(); ++i) CHECK_THAT(births[i], WithinAbs(0.05 + 0.25 * static_cast<double>(i), 1e-9));
    CHECK(state.loopsCompleted() == 4);
    CHECK_FALSE(state.finished());
}

TEST_CASE("non-looping emitter finishes at its duration and then stays silent") {
    const EmitterConfig cfg = rateOnly(50.0f, 0.5, false);
    EmitterState state;
    run(cfg, 0.1, 5, state);
    CHECK(state.finished());
    Rng rng(1);
    int extra = 0;
    state.advance(cfg, 1.0, rng, [&](double) { ++extra; });
    CHECK(extra == 0);
}

TEST_CASE("stop() silences an emitter immediately") {
    const EmitterConfig cfg = rateOnly(50.0f, 1.0, true);
    EmitterState state;
    state.stop();
    Rng rng(1);
    int n = 0;
    state.advance(cfg, 1.0, rng, [&](double) { ++n; });
    CHECK(n == 0);
}

TEST_CASE("a zero dt step emits nothing and changes nothing") {
    EmitterConfig cfg = rateOnly(50.0f, 1.0, false);
    cfg.bursts = {{.time = 0.0, .minCount = 3, .maxCount = 3}};
    EmitterState state;
    Rng rng(1);
    int n = 0;
    state.advance(cfg, 0.0, rng, [&](double) { ++n; });
    CHECK(n == 0);
    CHECK(state.elapsed() == 0.0);
}
