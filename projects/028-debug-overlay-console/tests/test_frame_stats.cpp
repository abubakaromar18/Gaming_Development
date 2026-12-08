#include "core/FrameStats.hpp"

#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <cmath>
#include <limits>
#include <stdexcept>

using Catch::Approx;
using dbg::FrameStats;

TEST_CASE("empty stats are all zero") {
    FrameStats s(8);
    REQUIRE(s.empty());
    REQUIRE(s.average() == 0.0);
    REQUIRE(s.fps() == 0.0);
    REQUIRE(s.percentile(99) == 0.0);
    REQUIRE(s.latest() == 0.0);
}

TEST_CASE("summary statistics over a partial window") {
    FrameStats s(8);
    for (double ms : {10.0, 20.0, 30.0}) s.push(ms / 1000.0);
    REQUIRE(s.count() == 3);
    REQUIRE(s.average() == Approx(0.020));
    REQUIRE(s.fps() == Approx(50.0));
    REQUIRE(s.min() == Approx(0.010));
    REQUIRE(s.max() == Approx(0.030));
    REQUIRE(s.latest() == Approx(0.030));
}

TEST_CASE("the window evicts the oldest samples and keeps order") {
    FrameStats s(4);
    for (int i = 1; i <= 6; ++i) s.push(i);
    REQUIRE(s.count() == 4);
    REQUIRE(s.at(0) == 3);
    REQUIRE(s.at(3) == 6);
    REQUIRE(s.average() == Approx(4.5));
    REQUIRE_THROWS_AS(s.at(4), std::out_of_range);
}

TEST_CASE("p99 exposes a single hitch that the average hides") {
    FrameStats s(100);
    for (int i = 0; i < 99; ++i) s.push(1.0 / 60.0);
    s.push(0.100); // one 100 ms stall
    REQUIRE(s.average() * 1000.0 < 18.0);     // looks fine
    REQUIRE(s.percentile(100) == Approx(0.100));
    REQUIRE(s.percentile(99) == Approx(1.0 / 60.0));
    REQUIRE(s.countOver(1.0 / 60.0 + 1e-6) == 1);
}

TEST_CASE("nearest-rank percentile") {
    FrameStats s(10);
    for (int i = 1; i <= 10; ++i) s.push(i);
    REQUIRE(s.percentile(0) == 1);
    REQUIRE(s.percentile(50) == 5);
    REQUIRE(s.percentile(90) == 9);
    REQUIRE(s.percentile(91) == 10);
    REQUIRE_THROWS_AS(s.percentile(101), std::invalid_argument);
}

TEST_CASE("invalid samples and configuration throw") {
    REQUIRE_THROWS_AS(FrameStats(0), std::invalid_argument);
    FrameStats s(4);
    REQUIRE_THROWS_AS(s.push(-0.001), std::invalid_argument);
    REQUIRE_THROWS_AS(s.push(std::numeric_limits<double>::quiet_NaN()), std::invalid_argument);
    REQUIRE_THROWS_AS(s.push(std::numeric_limits<double>::infinity()), std::invalid_argument);
    REQUIRE_THROWS_AS(s.graphCeiling(0.0), std::invalid_argument);
}

TEST_CASE("graph ceiling is a stable whole multiple of the budget") {
    const double budget = 1.0 / 60.0;
    FrameStats s(16);
    s.push(0.005);
    REQUIRE(s.graphCeiling(budget) == Approx(2 * budget)); // floor of 2x
    s.push(0.045);                                          // 2.7 budgets
    REQUIRE(s.graphCeiling(budget) == Approx(3 * budget));
}

TEST_CASE("the running average stays accurate over many laps") {
    FrameStats s(7);
    for (int i = 0; i < 1'000'000; ++i) s.push((i % 3 == 0) ? 0.1 : 1e-9);
    double exact = 0.0;
    for (std::size_t i = 0; i < s.count(); ++i) exact += s.at(i);
    exact /= static_cast<double>(s.count());
    REQUIRE(std::abs(s.average() - exact) < 1e-12);
    s.clear();
    REQUIRE(s.empty());
}
