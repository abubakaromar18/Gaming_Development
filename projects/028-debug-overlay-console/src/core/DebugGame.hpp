#pragma once

#include "core/BallSim.hpp"
#include "core/CVar.hpp"
#include "core/Console.hpp"
#include "core/FrameStats.hpp"
#include "core/Rng.hpp"
#include "core/WatchBoard.hpp"

#include <cstdint>
#include <optional>

namespace dbg {

struct GameConfig {
    float worldWidth = 1280.0f;
    float worldHeight = 720.0f;
    double fixedStep = 1.0 / 120.0; // simulation tick, seconds
    int maxStepsPerFrame = 8;       // spiral-of-death guard
    std::uint64_t seed = 1;
    std::size_t initialBalls = 40;
    std::size_t frameHistory = 240; // samples in the frame-time graph
};

// Composition root of the core: owns the demo world and every debug tool and
// wires them together through cvars and commands. The platform layer calls
// update() with the real frame time and reads state back to draw it.
//
// Cvars registered here (see `cvarlist` in game):
//   sim_gravity, sim_restitution, sim_max_balls (archived)
//   sim_timescale (cheat), sim_paused
//   r_hud, r_graph, r_watches, r_graph_budget_fps, fps_max (archived)
//   version (read-only), sv_cheats (from the builtins)
class DebugGame {
public:
    explicit DebugGame(GameConfig config = {});

    // Commands and cvar listeners capture `this`, so the object must not move.
    DebugGame(const DebugGame&) = delete;
    DebugGame& operator=(const DebugGame&) = delete;

    // Advances the simulation by `realDt` seconds of wall time, scaled by
    // sim_timescale and run in fixed steps. While sim_paused is set, only
    // ticks queued with the `step` command run.
    void update(double realDt);

    // Records the last frame's total duration for the HUD and graph.
    void recordFrameTime(double seconds) { frameStats_.push(seconds); }

    CVarRegistry& cvars() { return cvars_; }
    Console& console() { return console_; }
    const Console& console() const { return console_; }
    const FrameStats& frameStats() const { return frameStats_; }
    WatchBoard& watches() { return watches_; }
    const WatchBoard& watches() const { return watches_; }
    const BallSim& sim() const { return sim_; }

    std::uint64_t ticks() const { return ticks_; }
    std::uint64_t droppedSteps() const { return droppedSteps_; }
    bool quitRequested() const { return quitRequested_; }
    // One-shot: returns and clears a stall requested by `hitch <ms>`, which
    // the platform layer performs so the graph has a spike to show.
    std::optional<double> takeRequestedHitchMs();

    // Typed, cached views of hot cvars for the renderer.
    bool showHud() const { return hud_->asBool(); }
    bool showGraph() const { return graph_->asBool(); }
    bool showWatches() const { return watchesVar_->asBool(); }
    int fpsMax() const { return fpsMax_->asInt(); }
    double frameBudgetSeconds() const { return 1.0 / budgetFps_->asInt(); }

private:
    void registerCvars();
    void registerCommands();
    void tick(double dt);
    void postWatches(int stepsThisFrame);

    GameConfig config_;
    CVarRegistry cvars_;
    Console console_;
    FrameStats frameStats_;
    WatchBoard watches_;
    BallSim sim_;
    Rng rng_;

    // Handles resolved once at startup: reading a cvar in the hot path is a
    // pointer dereference, not a string lookup.
    const CVar* gravity_ = nullptr;
    const CVar* restitution_ = nullptr;
    const CVar* timescale_ = nullptr;
    const CVar* paused_ = nullptr;
    const CVar* maxBalls_ = nullptr;
    const CVar* hud_ = nullptr;
    const CVar* graph_ = nullptr;
    const CVar* watchesVar_ = nullptr;
    const CVar* budgetFps_ = nullptr;
    const CVar* fpsMax_ = nullptr;

    double accumulator_ = 0.0;
    std::uint64_t ticks_ = 0;
    std::uint64_t pendingSteps_ = 0;
    std::uint64_t droppedSteps_ = 0;
    bool quitRequested_ = false;
    std::optional<double> requestedHitchMs_;
};

} // namespace dbg
