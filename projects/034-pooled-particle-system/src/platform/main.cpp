// raylib shell for the particle system: reads input, owns the window, feeds
// the core a clamped frame dt, and hands the result to the renderer. The core
// is frame-rate independent (emission carries sub-step timing), so the demo
// uses the real variable frame time instead of a fixed step.

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <iterator>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include "core/ParticleSystem.hpp"
#include "core/Presets.hpp"
#include "platform/Renderer.hpp"
#include "raylib.h"

namespace {

struct Options {
    std::uint64_t seed = 1;
    std::size_t capacity = 20000;
};

constexpr std::string_view kUsage = "usage: particle_demo [--seed N] [--capacity N]";

std::uint64_t parseNumber(const char* flag, const char* text) {
    try {
        std::size_t used = 0;
        const unsigned long long v = std::stoull(text, &used);
        if (used != std::string(text).size()) throw std::invalid_argument(text);
        return v;
    } catch (const std::exception&) {
        throw std::invalid_argument(std::string(flag) + " expects a non-negative integer, got '" + text + "'");
    }
}

Options parseArgs(int argc, char** argv) {
    Options o;
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
        if (arg == "--help" || arg == "-h") {
            std::puts(kUsage.data());
            std::exit(EXIT_SUCCESS);
        }
        if (i + 1 >= argc) throw std::invalid_argument("missing value after " + std::string(arg));
        if (arg == "--seed") {
            o.seed = parseNumber(argv[i], argv[i + 1]);
        } else if (arg == "--capacity") {
            o.capacity = static_cast<std::size_t>(parseNumber(argv[i], argv[i + 1]));
            if (o.capacity == 0 || o.capacity > 1'000'000) throw std::invalid_argument("--capacity must be 1..1000000");
        } else {
            throw std::invalid_argument("unknown option " + std::string(arg));
        }
        ++i;
    }
    return o;
}

constexpr int kKeys[] = {KEY_ONE, KEY_TWO, KEY_THREE, KEY_FOUR, KEY_FIVE, KEY_SIX};
constexpr double kMaxFrameDt = 0.1;  // after a stall, simulate at most 100 ms

int run(const Options& opts) {
    SetConfigFlags(FLAG_MSAA_4X_HINT | FLAG_VSYNC_HINT | FLAG_WINDOW_RESIZABLE);
    InitWindow(1280, 720, "034 - Pooled Particle System");
    SetExitKey(KEY_ESCAPE);

    fx::ParticleSystem system(opts.capacity, 128);
    std::vector<fx::StyleId> styles;
    std::vector<std::string_view> names;
    const std::vector<fx::EmitterConfig> configs = fx::presets::all();
    for (const fx::EmitterConfig& c : configs) {
        styles.push_back(system.addStyle(c));
        names.push_back(c.name);
    }
    const fx::StyleId fountain = styles[4];
    const fx::StyleId fire = styles[5];

    auto startAmbient = [&] {
        const auto w = static_cast<float>(GetScreenWidth());
        const auto h = static_cast<float>(GetScreenHeight());
        system.play(fountain, {w * 0.15f, h - 50.0f});
        system.play(fire, {w * 0.85f, h - 50.0f});
    };
    startAmbient();

    fx::Rng rng(opts.seed);
    demo::HudInfo hud{names, 0, 1.0f, false};
    bool showHud = true;
    fx::EmitterHandle trail;

    {
        const demo::Renderer renderer;
        while (!WindowShouldClose()) {
            for (std::size_t k = 0; k < std::size(kKeys); ++k)
                if (IsKeyPressed(kKeys[k])) hud.selectedPreset = k;
            if (IsKeyPressed(KEY_SPACE)) hud.paused = !hud.paused;
            if (IsKeyPressed(KEY_T)) hud.timeScale = hud.timeScale < 1.0f ? 1.0f : 0.25f;
            if (IsKeyPressed(KEY_F1)) showHud = !showHud;
            if (IsKeyPressed(KEY_C)) {
                system.clear();
                startAmbient();
            }

            const Vector2 m = GetMousePosition();
            const fx::Vec2 mouse{m.x, m.y};
            if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) system.play(styles[hud.selectedPreset], mouse);
            // The trail emitter follows the cursor; fast mouse moves still
            // give a continuous ribbon thanks to sub-step interpolation.
            if (IsMouseButtonPressed(MOUSE_BUTTON_RIGHT)) trail = system.play(fire, mouse);
            if (IsMouseButtonDown(MOUSE_BUTTON_RIGHT)) system.moveTo(trail, mouse);
            if (IsMouseButtonReleased(MOUSE_BUTTON_RIGHT)) system.stop(trail);

            if (!hud.paused) {
                const double dt = std::min(static_cast<double>(GetFrameTime()), kMaxFrameDt) * hud.timeScale;
                system.update(dt, rng);
            }

            BeginDrawing();
            ClearBackground(Color{14, 16, 24, 255});
            renderer.drawParticles(system);
            if (showHud) renderer.drawHud(system.stats(), hud);
            EndDrawing();
        }
    }

    CloseWindow();
    return EXIT_SUCCESS;
}

} // namespace

int main(int argc, char** argv) {
    try {
        return run(parseArgs(argc, argv));
    } catch (const std::exception& e) {
        std::fprintf(stderr, "particle_demo: %s\n%s\n", e.what(), kUsage.data());
        return EXIT_FAILURE;
    }
}
