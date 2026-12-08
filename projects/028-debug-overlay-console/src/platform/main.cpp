// raylib front end: window, input, file I/O, and the frame loop. Everything
// it shows comes from dbg::DebugGame; everything it does to the game goes
// through the console, the same path a human uses.

#include "core/DebugGame.hpp"
#include "platform/ConsoleInput.hpp"
#include "platform/OverlayRenderer.hpp"

#include <raylib.h>

#include <array>
#include <charconv>
#include <cstdio>
#include <filesystem>
#include <format>
#include <fstream>
#include <sstream>
#include <string>
#include <string_view>

namespace {

constexpr int kWindowWidth = 1280;
constexpr int kWindowHeight = 720;
constexpr const char* kDefaultConfig = "debugcon.cfg";

struct Options {
    std::uint64_t seed = 1;
    std::string configPath = kDefaultConfig;
};

bool parseOptions(int argc, char** argv, Options& out) {
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
        if (arg == "--seed" && i + 1 < argc) {
            const std::string_view v = argv[++i];
            const auto [ptr, ec] = std::from_chars(v.data(), v.data() + v.size(), out.seed);
            if (ec != std::errc{} || ptr != v.data() + v.size()) {
                std::fprintf(stderr, "--seed expects a non-negative integer\n");
                return false;
            }
        } else if (arg == "--config" && i + 1 < argc) {
            out.configPath = argv[++i];
        } else {
            std::fprintf(stderr, "usage: %s [--seed N] [--config FILE]\n", argv[0]);
            return false;
        }
    }
    return true;
}

// Key bindings are just console lines, as in Quake's `bind`: there is one
// path for changing the game, and it is logged.
struct Binding {
    int key;
    const char* command;
};
constexpr std::array<Binding, 5> kBindings = {{
    {KEY_F1, "toggle r_hud"},
    {KEY_F2, "toggle r_graph"},
    {KEY_F3, "toggle r_watches"},
    {KEY_P, "toggle sim_paused"},
    {KEY_N, "step"},
}};

void registerPlatformCommands(dbg::Console& console, const std::string& defaultConfig) {
    console.registerCommand({
        .name = "exec",
        .usage = "exec <file>",
        .description = "run every line of a config/script file",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [](dbg::Console& c, std::span<const std::string> args) {
                std::ifstream in(args[1]);
                if (!in) {
                    c.error(std::format("exec: cannot open '{}'", args[1]));
                    return;
                }
                std::stringstream text;
                text << in.rdbuf();
                c.executeScript(text.str());
                c.print(std::format("executed {}", args[1]));
            },
    });
    console.registerCommand({
        .name = "writeconfig",
        .usage = "writeconfig [file]",
        .description = "save modified archived cvars and aliases",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [defaultConfig](dbg::Console& c, std::span<const std::string> args) {
                const std::string path = args.size() > 1 ? args[1] : defaultConfig;
                std::ofstream out(path);
                if (!out) {
                    c.error(std::format("writeconfig: cannot write '{}'", path));
                    return;
                }
                out << "// written by writeconfig\n" << c.cvars().serializeArchived();
                for (const auto& [name, body] : c.aliases()) {
                    out << "alias " << name << ' ' << dbg::quoteIfNeeded(body) << '\n';
                }
                c.print(std::format("wrote {}", path));
            },
    });
    console.registerCommand({
        .name = "screenshot",
        .usage = "screenshot [file.png]",
        .description = "save a PNG of the current frame",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [](dbg::Console& c, std::span<const std::string> args) {
                const std::string path = args.size() > 1 ? args[1] : "screenshot.png";
                TakeScreenshot(path.c_str());
                c.print(std::format("saved {}", path));
            },
    });
}

} // namespace

int main(int argc, char** argv) {
    Options options;
    if (!parseOptions(argc, argv, options)) {
        return 2;
    }

    dbg::GameConfig config;
    config.worldWidth = kWindowWidth;
    config.worldHeight = kWindowHeight;
    config.seed = options.seed;
    dbg::DebugGame game(config);
    dbg::Console& console = game.console();
    registerPlatformCommands(console, options.configPath);

    SetTraceLogLevel(LOG_WARNING);
    InitWindow(kWindowWidth, kWindowHeight, "028 - Debug Overlay & Console");
    SetExitKey(KEY_NULL); // Esc closes the console instead of the game

    console.print("Debug console ready. Press ` to toggle, type `help`.");
    if (std::filesystem::exists(options.configPath)) {
        console.execute("exec " + dbg::quoteIfNeeded(options.configPath));
    }

    ConsoleInput consoleInput(console);
    OverlayRenderer renderer;
    int appliedFpsMax = -1;
    double lastDrawMs = 0.0;

    while (!WindowShouldClose() && !game.quitRequested()) {
        const float frameTime = GetFrameTime();
        game.recordFrameTime(frameTime);

        consoleInput.update(frameTime);
        if (!consoleInput.isOpen()) {
            for (const Binding& b : kBindings) {
                if (IsKeyPressed(b.key)) console.submit(b.command);
            }
        }

        const double updateStart = GetTime();
        game.update(frameTime);
        game.watches().watchf("cpu.update", "{:.3f} ms", (GetTime() - updateStart) * 1e3);
        // Drawing happens after this frame's watches are read, so report the
        // previous frame's draw time; posting it later would mark it stale.
        game.watches().watchf("cpu.draw+present", "{:.3f} ms", lastDrawMs);

        if (game.fpsMax() != appliedFpsMax) {
            appliedFpsMax = game.fpsMax();
            SetTargetFPS(appliedFpsMax);
        }
        if (const auto hitch = game.takeRequestedHitchMs()) {
            WaitTime(*hitch / 1000.0);
        }

        const double drawStart = GetTime();
        BeginDrawing();
        renderer.draw(game, consoleInput);
        EndDrawing();
        lastDrawMs = (GetTime() - drawStart) * 1e3;
    }

    CloseWindow();
    return 0;
}
