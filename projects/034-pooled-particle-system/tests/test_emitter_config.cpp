#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <cmath>
#include <stdexcept>

#include "core/EmitterConfig.hpp"
#include "core/Presets.hpp"

using namespace fx;
using Catch::Matchers::ContainsSubstring;

namespace {

EmitterConfig valid() {
    EmitterConfig c;
    c.name = "test";
    c.rate = 10.0f;
    return c;
}

} // namespace

TEST_CASE("every built-in preset validates") {
    for (const EmitterConfig& c : presets::all()) {
        INFO(c.name);
        CHECK_NOTHROW(c.validate());
    }
}

TEST_CASE("validation names the effect and the bad field") {
    EmitterConfig c = valid();
    c.name = "boom";
    c.duration = 0.0;
    CHECK_THROWS_WITH(c.validate(), ContainsSubstring("boom") && ContainsSubstring("duration"));
}

TEST_CASE("validation rejects bad configurations") {
    auto rejects = [](auto mutate) {
        EmitterConfig c = valid();
        mutate(c);
        CHECK_THROWS_AS(c.validate(), std::invalid_argument);
    };
    rejects([](EmitterConfig& c) { c.rate = -1.0f; });
    rejects([](EmitterConfig& c) { c.rate = 0.0f; });  // no bursts either: emits nothing
    rejects([](EmitterConfig& c) { c.duration = NAN; });
    rejects([](EmitterConfig& c) { c.lifetime = {0.0f, 1.0f}; });
    rejects([](EmitterConfig& c) { c.speed = {5.0f, 1.0f}; });
    rejects([](EmitterConfig& c) { c.startSize = {-1.0f, 1.0f}; });
    rejects([](EmitterConfig& c) { c.drag = -0.5f; });
    rejects([](EmitterConfig& c) { c.spread = -0.1f; });
    rejects([](EmitterConfig& c) { c.gravity = {INFINITY, 0.0f}; });
    rejects([](EmitterConfig& c) { c.shape = SpawnShape::circle(-2.0f); });
    rejects([](EmitterConfig& c) { c.bursts = {{.time = 0.0, .minCount = 5, .maxCount = 2}}; });
    rejects([](EmitterConfig& c) { c.bursts = {{.time = 0.0, .minCount = 1, .maxCount = 1, .cycles = 0}}; });
    rejects([](EmitterConfig& c) {  // repeating burst with no interval
        c.bursts = {{.time = 0.0, .minCount = 1, .maxCount = 1, .cycles = 3}};
    });
    rejects([](EmitterConfig& c) {  // third cycle lands exactly at the end
        c.duration = 1.0;
        c.bursts = {{.time = 0.2, .minCount = 1, .maxCount = 1, .cycles = 3, .interval = 0.4}};
    });
    rejects([](EmitterConfig& c) { c.bursts.assign(EmitterConfig::kMaxBursts + 1, Burst{.minCount = 1, .maxCount = 1}); });
}

TEST_CASE("a burst-only effect with no rate is valid") {
    EmitterConfig c = valid();
    c.rate = 0.0f;
    c.bursts = {{.time = 0.0, .minCount = 1, .maxCount = 1}};
    CHECK_NOTHROW(c.validate());
}

TEST_CASE("spawn shapes sample inside their bounds") {
    Rng rng(7);
    const SpawnShape circle = SpawnShape::circle(10.0f);
    const SpawnShape box = SpawnShape::box(3.0f, 5.0f);
    int outerHalf = 0;
    for (int i = 0; i < 4000; ++i) {
        const Vec2 p = circle.sample(rng);
        const float r = std::sqrt(p.x * p.x + p.y * p.y);
        REQUIRE(r <= 10.0f + 1e-4f);
        if (r > 10.0f / std::sqrt(2.0f)) ++outerHalf;  // outer ring holds half the disc's area

        const Vec2 q = box.sample(rng);
        REQUIRE(std::abs(q.x) <= 3.0f);
        REQUIRE(std::abs(q.y) <= 5.0f);
    }
    // Uniform by area: about half the samples fall in the outer ring.
    CHECK(outerHalf > 1800);
    CHECK(outerHalf < 2200);
    CHECK(SpawnShape::point().sample(rng).x == 0.0f);
}
