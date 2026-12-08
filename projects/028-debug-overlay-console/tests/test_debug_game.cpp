#include "core/DebugGame.hpp"

#include <catch2/catch_test_macros.hpp>

#include <stdexcept>

using namespace dbg;

namespace {

constexpr double kFrame = 1.0 / 60.0;

GameConfig smallConfig(std::uint64_t seed = 7) {
    GameConfig c;
    c.seed = seed;
    c.initialBalls = 12;
    return c;
}

bool sameWorld(const BallSim& a, const BallSim& b) {
    if (a.balls().size() != b.balls().size()) return false;
    for (std::size_t i = 0; i < a.balls().size(); ++i) {
        const Ball& x = a.balls()[i];
        const Ball& y = b.balls()[i];
        if (x.x != y.x || x.y != y.y || x.vx != y.vx || x.vy != y.vy || x.radius != y.radius) {
            return false;
        }
    }
    return true;
}

bool hasError(const Console& c) {
    for (const auto& l : c.lines()) {
        if (l.severity == Severity::Error) return true;
    }
    return false;
}

} // namespace

TEST_CASE("the world is deterministic for a seed") {
    DebugGame a(smallConfig(42));
    DebugGame b(smallConfig(42));
    for (int i = 0; i < 120; ++i) {
        a.update(kFrame);
        b.update(kFrame);
    }
    REQUIRE(sameWorld(a.sim(), b.sim()));
    REQUIRE(a.ticks() == 240); // 120 Hz sim, 60 Hz frames

    DebugGame c(smallConfig(43));
    REQUIRE_FALSE(sameWorld(a.sim(), c.sim()));
}

TEST_CASE("reseed reproduces the starting scene") {
    DebugGame a(smallConfig(5));
    DebugGame b(smallConfig(99));
    b.console().execute("reseed 5");
    REQUIRE(sameWorld(a.sim(), b.sim()));
}

TEST_CASE("balls stay inside the world") {
    DebugGame g(smallConfig());
    g.console().execute("spawn 200; sim_gravity 5000; sim_restitution 1");
    for (int i = 0; i < 600; ++i) g.update(kFrame);
    for (const Ball& ball : g.sim().balls()) {
        REQUIRE(ball.x >= ball.radius);
        REQUIRE(ball.x <= g.sim().width() - ball.radius);
        REQUIRE(ball.y >= ball.radius);
        REQUIRE(ball.y <= g.sim().height() - ball.radius);
    }
}

TEST_CASE("pause freezes the sim and step advances exact ticks") {
    DebugGame g(smallConfig());
    g.console().execute("step");
    REQUIRE(g.console().lines().back().severity == Severity::Warning);

    g.console().execute("sim_paused 1");
    const auto before = g.ticks();
    for (int i = 0; i < 30; ++i) g.update(kFrame);
    REQUIRE(g.ticks() == before);

    g.console().execute("step 3");
    g.update(kFrame);
    REQUIRE(g.ticks() == before + 3);
    g.update(kFrame);
    REQUIRE(g.ticks() == before + 3);
}

TEST_CASE("sim_timescale is a cheat and scales simulated time") {
    DebugGame g(smallConfig());
    g.console().execute("sim_timescale 2");
    REQUIRE(hasError(g.console()));
    g.console().execute("sv_cheats 1; sim_timescale 2");
    const auto before = g.ticks();
    for (int i = 0; i < 60; ++i) g.update(kFrame);
    REQUIRE(g.ticks() - before == 240);
}

TEST_CASE("a long frame drops the backlog instead of spiraling") {
    DebugGame g(smallConfig());
    g.update(1.0); // e.g. a debugger breakpoint
    REQUIRE(g.ticks() == 8);
    REQUIRE(g.droppedSteps() >= 111); // 112 budgeted ticks, minus rounding
    REQUIRE(g.droppedSteps() <= 112);
    g.update(kFrame);
    REQUIRE(g.ticks() == 10);
}

TEST_CASE("spawn respects sim_max_balls and validates input") {
    DebugGame g(smallConfig());
    g.console().execute("sim_max_balls 20; spawn 100");
    REQUIRE(g.sim().balls().size() == 20);
    REQUIRE(g.console().lines().back().severity == Severity::Warning);
    g.console().execute("spawn -3");
    REQUIRE(g.console().lines().back().severity == Severity::Error);
    g.console().execute("clearballs; spawn");
    REQUIRE(g.sim().balls().size() == 10);
}

TEST_CASE("hitch and quit are one-shot requests for the platform layer") {
    DebugGame g(smallConfig());
    REQUIRE_FALSE(g.takeRequestedHitchMs());
    g.console().execute("hitch 50");
    REQUIRE(g.takeRequestedHitchMs() == 50.0);
    REQUIRE_FALSE(g.takeRequestedHitchMs());
    g.console().execute("hitch 0");
    REQUIRE(g.console().lines().back().severity == Severity::Error);
    REQUIRE_FALSE(g.quitRequested());
    g.console().execute("quit");
    REQUIRE(g.quitRequested());
}

TEST_CASE("overlay settings are cvars") {
    DebugGame g(smallConfig());
    REQUIRE(g.showHud());
    g.console().execute("toggle r_hud; r_graph 0; r_graph_budget_fps 30");
    REQUIRE_FALSE(g.showHud());
    REQUIRE_FALSE(g.showGraph());
    REQUIRE(g.frameBudgetSeconds() == 1.0 / 30.0);
    g.console().execute("version 2");
    REQUIRE(hasError(g.console()));
}

TEST_CASE("watches report sim state each frame") {
    DebugGame g(smallConfig());
    g.update(kFrame);
    const auto& entries = g.watches().entries();
    REQUIRE_FALSE(entries.empty());
    REQUIRE(entries[0].key == "sim.balls");
    REQUIRE(entries[0].value == "12 / 5000");
}

TEST_CASE("stats summarizes recorded frame times") {
    DebugGame g(smallConfig());
    for (int i = 0; i < 10; ++i) g.recordFrameTime(0.010);
    g.recordFrameTime(0.040);
    g.console().execute("stats");
    REQUIRE(g.console().lines().back().text.starts_with("11 frames"));
    REQUIRE(g.console().lines().back().text.find("1 over budget") != std::string::npos);
}

TEST_CASE("invalid configuration and frame deltas throw") {
    GameConfig bad;
    bad.fixedStep = 0.0;
    REQUIRE_THROWS_AS(DebugGame(bad), std::invalid_argument);
    DebugGame g(smallConfig());
    REQUIRE_THROWS_AS(g.update(-1.0), std::invalid_argument);
}
