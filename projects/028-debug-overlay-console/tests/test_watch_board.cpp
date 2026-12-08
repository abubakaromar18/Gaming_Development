#include "core/WatchBoard.hpp"

#include <catch2/catch_test_macros.hpp>

#include <stdexcept>

using dbg::WatchBoard;

TEST_CASE("watches keep first-posted order and update in place") {
    WatchBoard w;
    w.beginFrame();
    w.watch("b", "1");
    w.watch("a", "2");
    w.beginFrame();
    w.watch("a", "3");
    w.watch("b", "4");
    REQUIRE(w.entries().size() == 2);
    REQUIRE(w.entries()[0].key == "b");
    REQUIRE(w.entries()[0].value == "4");
    REQUIRE(w.entries()[1].value == "3");
}

TEST_CASE("watchf formats values") {
    WatchBoard w;
    w.beginFrame();
    w.watchf("pos", "({:.1f}, {})", 1.25, 7);
    REQUIRE(w.entries()[0].value == "(1.2, 7)");
}

TEST_CASE("entries go stale, then expire") {
    WatchBoard w(3);
    w.beginFrame();
    w.watch("once", "x");
    w.watch("always", "y");
    for (int frame = 0; frame < 3; ++frame) {
        w.beginFrame();
        w.watch("always", "y");
        REQUIRE(w.entries()[0].stale);
        REQUIRE_FALSE(w.entries()[1].stale);
    }
    w.beginFrame();
    REQUIRE(w.entries().size() == 1);
    REQUIRE(w.entries()[0].key == "always");
}

TEST_CASE("zero expiry is rejected") {
    REQUIRE_THROWS_AS(WatchBoard(0), std::invalid_argument);
}
