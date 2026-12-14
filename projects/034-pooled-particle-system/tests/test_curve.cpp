#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_floating_point.hpp>

#include <cmath>
#include <stdexcept>

#include "core/Curve.hpp"

using namespace fx;
using Catch::Matchers::WithinAbs;

TEST_CASE("curve interpolates linearly between keys") {
    const Curve c{{0.0f, 0.0f}, {0.5f, 10.0f}, {1.0f, 0.0f}};
    CHECK_THAT(c.evaluate(0.0f), WithinAbs(0.0, 1e-6));
    CHECK_THAT(c.evaluate(0.25f), WithinAbs(5.0, 1e-5));
    CHECK_THAT(c.evaluate(0.5f), WithinAbs(10.0, 1e-6));
    CHECK_THAT(c.evaluate(0.75f), WithinAbs(5.0, 1e-5));
    CHECK_THAT(c.evaluate(1.0f), WithinAbs(0.0, 1e-6));
}

TEST_CASE("curve clamps outside its first and last keys") {
    const Curve c{{0.2f, 3.0f}, {0.8f, 7.0f}};
    CHECK(c.evaluate(-1.0f) == 3.0f);
    CHECK(c.evaluate(0.1f) == 3.0f);
    CHECK(c.evaluate(0.9f) == 7.0f);
    CHECK(c.evaluate(2.0f) == 7.0f);
}

TEST_CASE("constant curve returns its value everywhere") {
    const Curve c = Curve::constant(4.5f);
    CHECK(c.keys().size() == 1);
    for (float t : {0.0f, 0.3f, 1.0f}) CHECK(c.evaluate(t) == 4.5f);
}

TEST_CASE("curve rejects malformed keys") {
    CHECK_THROWS_AS(Curve({}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{0.5f, 1.0f}, {0.5f, 2.0f}}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{0.6f, 1.0f}, {0.2f, 2.0f}}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{-0.1f, 1.0f}}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{1.5f, 1.0f}}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{NAN, 1.0f}}), std::invalid_argument);
    CHECK_THROWS_AS((Curve{{0.0f, 0}, {0.1f, 0}, {0.2f, 0}, {0.3f, 0}, {0.4f, 0},
                           {0.5f, 0}, {0.6f, 0}, {0.7f, 0}, {0.8f, 0}}),
                    std::invalid_argument);
}

TEST_CASE("gradient blends every color channel including alpha") {
    const Gradient g{{0.0f, Color4{1, 0, 0, 1}}, {1.0f, Color4{0, 0, 1, 0}}};
    const Color4 mid = g.evaluate(0.5f);
    CHECK_THAT(mid.r, WithinAbs(0.5, 1e-6));
    CHECK_THAT(mid.g, WithinAbs(0.0, 1e-6));
    CHECK_THAT(mid.b, WithinAbs(0.5, 1e-6));
    CHECK_THAT(mid.a, WithinAbs(0.5, 1e-6));
}

TEST_CASE("baked track is exact at the endpoints and close everywhere else") {
    const Curve c{{0.0f, 0.6f}, {0.15f, 1.2f}, {0.37f, 0.1f}, {1.0f, 2.0f}};
    const BakedTrack<float> baked(c);
    CHECK(baked.sample(0.0f) == c.evaluate(0.0f));
    CHECK(baked.sample(1.0f) == c.evaluate(1.0f));
    CHECK(baked.sample(-3.0f) == c.evaluate(0.0f));
    CHECK(baked.sample(5.0f) == c.evaluate(1.0f));

    // Error is bounded by how much a key corner can cut inside one sample
    // interval: at most |slope change| * interval / 2 per corner.
    float maxError = 0.0f;
    for (int i = 0; i <= 10000; ++i) {
        const float t = static_cast<float>(i) / 10000.0f;
        maxError = std::max(maxError, std::abs(baked.sample(t) - c.evaluate(t)));
    }
    CHECK(maxError < 0.05f);
}

TEST_CASE("baked track reproduces a linear curve exactly") {
    const Curve line{{0.0f, 2.0f}, {1.0f, 6.0f}};
    const BakedTrack<float, 16> baked(line);
    for (int i = 0; i <= 100; ++i) {
        const float t = static_cast<float>(i) / 100.0f;
        CHECK_THAT(baked.sample(t), WithinAbs(line.evaluate(t), 1e-5));
    }
}
