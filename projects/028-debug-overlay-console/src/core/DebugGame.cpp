#include "core/DebugGame.hpp"

#include "core/Builtins.hpp"

#include <charconv>
#include <cmath>
#include <format>
#include <stdexcept>

namespace dbg {

namespace {

// Strict integer argument parsing for commands: "12" ok, "12x" / "-1" not.
std::optional<std::uint64_t> parseCount(const std::string& text) {
    std::uint64_t value = 0;
    const auto [ptr, ec] = std::from_chars(text.data(), text.data() + text.size(), value);
    if (ec != std::errc{} || ptr != text.data() + text.size()) {
        return std::nullopt;
    }
    return value;
}

} // namespace

DebugGame::DebugGame(GameConfig config)
    : config_(config),
      console_(cvars_),
      frameStats_(config.frameHistory),
      sim_(config.worldWidth, config.worldHeight),
      rng_(config.seed) {
    if (!(config_.fixedStep > 0.0) || config_.maxStepsPerFrame <= 0) {
        throw std::invalid_argument("fixed step and max steps per frame must be positive");
    }
    registerBuiltins(console_);
    registerCvars();
    registerCommands();
    sim_.spawn(config_.initialBalls, static_cast<std::size_t>(maxBalls_->asInt()), rng_);
}

void DebugGame::registerCvars() {
    using namespace CVarFlag;
    gravity_ = &cvars_.add({.name = "sim_gravity",
                            .description = "downward acceleration in px/s^2",
                            .defaultValue = 600.0f,
                            .min = -5000.0,
                            .max = 5000.0,
                            .flags = Archive});
    restitution_ = &cvars_.add({.name = "sim_restitution",
                                .description = "fraction of speed kept on a wall bounce",
                                .defaultValue = 0.85f,
                                .min = 0.0,
                                .max = 1.0,
                                .flags = Archive});
    timescale_ = &cvars_.add({.name = "sim_timescale",
                              .description = "simulation speed multiplier",
                              .defaultValue = 1.0f,
                              .min = 0.05,
                              .max = 8.0,
                              .flags = Cheat});
    paused_ = &cvars_.add({.name = "sim_paused",
                           .description = "freeze the simulation (use `step` to advance)",
                           .defaultValue = false});
    maxBalls_ = &cvars_.add({.name = "sim_max_balls",
                             .description = "upper bound on live balls",
                             .defaultValue = 5000,
                             .min = 1.0,
                             .max = 50000.0,
                             .flags = Archive});
    hud_ = &cvars_.add({.name = "r_hud",
                        .description = "draw the stats HUD",
                        .defaultValue = true,
                        .flags = Archive});
    graph_ = &cvars_.add({.name = "r_graph",
                          .description = "draw the frame-time graph",
                          .defaultValue = true,
                          .flags = Archive});
    watchesVar_ = &cvars_.add({.name = "r_watches",
                               .description = "draw watched debug values",
                               .defaultValue = true,
                               .flags = Archive});
    budgetFps_ = &cvars_.add({.name = "r_graph_budget_fps",
                              .description = "frame rate whose budget line the graph draws",
                              .defaultValue = 60,
                              .min = 10.0,
                              .max = 480.0,
                              .flags = Archive});
    fpsMax_ = &cvars_.add({.name = "fps_max",
                           .description = "frame-rate cap, 0 = uncapped",
                           .defaultValue = 144,
                           .min = 0.0,
                           .max = 1000.0,
                           .flags = Archive});
    cvars_.add({.name = "version",
                .description = "build identifier",
                .defaultValue = std::string("028-debug-overlay-console 1.0"),
                .flags = ReadOnly});

    // Pausing from the console should not leave a backlog of time to replay.
    cvars_.onChange("sim_paused", [this](const CVar&) { accumulator_ = 0.0; });
}

void DebugGame::registerCommands() {
    console_.registerCommand({
        .name = "spawn",
        .usage = "spawn [count=10]",
        .description = "add random balls (capped by sim_max_balls)",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [this](Console& c, std::span<const std::string> args) {
                const auto count = args.size() > 1 ? parseCount(args[1]) : std::optional<std::uint64_t>{10};
                if (!count) {
                    c.error("spawn: count must be a non-negative integer");
                    return;
                }
                const std::size_t added =
                    sim_.spawn(*count, static_cast<std::size_t>(maxBalls_->asInt()), rng_);
                if (added < *count) {
                    c.warn(std::format("spawned {} of {} (sim_max_balls = {})", added, *count,
                                       maxBalls_->asInt()));
                } else {
                    c.print(std::format("spawned {}; {} balls live", added, sim_.balls().size()));
                }
            },
    });

    console_.registerCommand({
        .name = "clearballs",
        .usage = "clearballs",
        .description = "remove every ball",
        .handler =
            [this](Console& c, std::span<const std::string>) {
                sim_.clear();
                c.print("world cleared");
            },
    });

    console_.registerCommand({
        .name = "reseed",
        .usage = "reseed <seed>",
        .description = "restart the world from a seed (same seed, same scene)",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [this](Console& c, std::span<const std::string> args) {
                const auto seed = parseCount(args[1]);
                if (!seed) {
                    c.error("reseed: seed must be a non-negative integer");
                    return;
                }
                rng_.reseed(*seed);
                sim_.clear();
                sim_.spawn(config_.initialBalls, static_cast<std::size_t>(maxBalls_->asInt()), rng_);
                accumulator_ = 0.0;
                c.print(std::format("world reseeded with {}", *seed));
            },
    });

    console_.registerCommand({
        .name = "step",
        .usage = "step [ticks=1]",
        .description = "while paused, advance exactly N fixed ticks",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [this](Console& c, std::span<const std::string> args) {
                if (!paused_->asBool()) {
                    c.warn("step only works while paused: set sim_paused 1");
                    return;
                }
                const auto n = args.size() > 1 ? parseCount(args[1]) : std::optional<std::uint64_t>{1};
                if (!n || *n == 0 || *n > 10000) {
                    c.error("step: ticks must be an integer in [1, 10000]");
                    return;
                }
                pendingSteps_ += *n;
            },
    });

    console_.registerCommand({
        .name = "hitch",
        .usage = "hitch <ms>",
        .description = "stall one frame for N ms to test the frame graph",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [this](Console& c, std::span<const std::string> args) {
                const auto ms = parseCount(args[1]);
                if (!ms || *ms == 0 || *ms > 1000) {
                    c.error("hitch: ms must be an integer in [1, 1000]");
                    return;
                }
                requestedHitchMs_ = static_cast<double>(*ms);
            },
    });

    console_.registerCommand({
        .name = "stats",
        .usage = "stats",
        .description = "print frame-time statistics for the graph window",
        .handler =
            [this](Console& c, std::span<const std::string>) {
                const FrameStats& s = frameStats_;
                const double budget = frameBudgetSeconds();
                c.print(std::format("{} frames: avg {:.2f} ms ({:.0f} fps), min {:.2f}, p99 {:.2f}, "
                                    "max {:.2f} ms, {} over budget",
                                    s.count(), s.average() * 1e3, s.fps(), s.min() * 1e3,
                                    s.percentile(99.0) * 1e3, s.max() * 1e3, s.countOver(budget)));
            },
    });

    console_.registerCommand({
        .name = "quit",
        .usage = "quit",
        .description = "exit the game",
        .handler = [this](Console&, std::span<const std::string>) { quitRequested_ = true; },
    });
}

void DebugGame::update(double realDt) {
    if (!std::isfinite(realDt) || realDt < 0.0) {
        throw std::invalid_argument("frame delta must be finite and non-negative");
    }
    watches_.beginFrame();

    int steps = 0;
    if (paused_->asBool()) {
        // Single-stepping runs queued ticks at full speed; they are not
        // limited by maxStepsPerFrame because the user asked for them.
        while (pendingSteps_ > 0) {
            tick(config_.fixedStep);
            --pendingSteps_;
            ++steps;
        }
    } else {
        pendingSteps_ = 0;
        accumulator_ += realDt * timescale_->asFloat();
        while (accumulator_ >= config_.fixedStep && steps < config_.maxStepsPerFrame) {
            tick(config_.fixedStep);
            accumulator_ -= config_.fixedStep;
            ++steps;
        }
        // Too far behind (breakpoint, hitch, huge timescale): drop the
        // backlog instead of trying to catch up and making the next frame
        // slower still. Losing a fraction of a tick here is invisible.
        if (accumulator_ >= config_.fixedStep) {
            droppedSteps_ += static_cast<std::uint64_t>(accumulator_ / config_.fixedStep);
            accumulator_ = 0.0;
        }
    }
    postWatches(steps);
}

void DebugGame::tick(double dt) {
    const SimParams params{.gravity = gravity_->asFloat(), .restitution = restitution_->asFloat()};
    sim_.step(static_cast<float>(dt), params);
    ++ticks_;
}

void DebugGame::postWatches(int stepsThisFrame) {
    watches_.watchf("sim.balls", "{} / {}", sim_.balls().size(), maxBalls_->asInt());
    watches_.watchf("sim.ticks", "{}", ticks_);
    watches_.watchf("sim.steps/frame", "{}", stepsThisFrame);
    watches_.watchf("sim.dropped", "{}", droppedSteps_);
    watches_.watchf("sim.energy", "{:.3g}", sim_.kineticEnergy());
    watches_.watchf("sim.timescale", "{:.2f}x{}", timescale_->asFloat(),
                    paused_->asBool() ? " (paused)" : "");
}

std::optional<double> DebugGame::takeRequestedHitchMs() {
    auto ms = requestedHitchMs_;
    requestedHitchMs_.reset();
    return ms;
}

} // namespace dbg
