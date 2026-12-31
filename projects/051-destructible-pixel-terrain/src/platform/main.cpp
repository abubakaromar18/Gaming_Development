// raylib shell for the destructible terrain sandbox: owns the window, reads
// input, runs the core World at a fixed 120 Hz, syncs dirty terrain chunks to
// the GPU, and draws worms, projectiles, debris and effects on top.

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

#include "core/FixedStep.hpp"
#include "core/Painter.hpp"
#include "core/TerrainGen.hpp"
#include "core/World.hpp"
#include "platform/TerrainRenderer.hpp"
#include "raylib.h"

namespace {

using terrain::Vec2;

constexpr int kMapWidth = 640;
constexpr int kMapHeight = 360;
constexpr float kScale = 2.0f;  // chunky pixels: one terrain pixel is 2×2 on screen
constexpr double kTick = 1.0 / 120.0;
constexpr int kMaxTicksPerFrame = 12;

constexpr std::string_view kUsage =
    "usage: terrain_demo [--seed N] [--frames N] [--screenshot FILE]\n"
    "  --frames N         run a scripted N-frame demo, print stats and exit\n"
    "  --screenshot FILE  with --frames: save the last frame as a PNG";

struct Options {
    std::uint64_t seed = 1;
    int frames = 0;  // 0 = interactive
    std::string screenshot;
};

std::uint64_t parseNumber(std::string_view flag, const char* text) {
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
            o.seed = parseNumber(arg, argv[i + 1]);
        } else if (arg == "--frames") {
            const std::uint64_t n = parseNumber(arg, argv[i + 1]);
            if (n == 0 || n > 1'000'000) throw std::invalid_argument("--frames must be 1..1000000");
            o.frames = static_cast<int>(n);
        } else if (arg == "--screenshot") {
            o.screenshot = argv[i + 1];
        } else {
            throw std::invalid_argument("unknown option " + std::string(arg));
        }
        ++i;
    }
    if (!o.screenshot.empty() && o.frames == 0) throw std::invalid_argument("--screenshot needs --frames");
    return o;
}

std::unique_ptr<terrain::World> makeWorld(std::uint64_t seed) {
    terrain::GenParams params;
    params.width = kMapWidth;
    params.height = kMapHeight;
    terrain::Rng gen(seed);
    auto world = std::make_unique<terrain::World>(
        terrain::generateTerrain(params, gen, terrain::Painter::kShadeDepth), terrain::WorldConfig{}, seed);
    for (const float fx : {0.22f, 0.36f, 0.5f, 0.64f, 0.78f}) world->addWorm(fx * kMapWidth);
    world->randomizeWind();
    return world;
}

Vector2 toScreen(Vec2 p) { return {p.x * kScale, p.y * kScale}; }

Color toColor(terrain::Rgba c) { return {c.r, c.g, c.b, c.a}; }

// Short-lived visual effects driven by world events. Purely cosmetic, so
// they live here rather than in the core.
struct Effects {
    struct Flash {
        Vec2 pos;
        float radius;
        float life;
    };
    struct Tracer {
        Vec2 from;
        Vec2 to;
        float life;
    };
    struct Popup {
        Vec2 pos;
        std::string text;
        float life;
    };
    std::vector<Flash> flashes;
    std::vector<Tracer> tracers;
    std::vector<Popup> popups;
    std::vector<std::string> log;

    void absorb(const std::vector<terrain::Event>& events) {
        for (const terrain::Event& e : events) {
            switch (e.type) {
            case terrain::EventType::Explosion:
                flashes.push_back({e.pos, e.amount, 0.35f});
                break;
            case terrain::EventType::WeaponFired:
                if (terrain::lengthSq(e.target - e.pos) > 1.0f) tracers.push_back({e.pos, e.target, 0.15f});
                break;
            case terrain::EventType::WormHurt:
                popups.push_back({e.pos, std::to_string(static_cast<int>(std::lround(e.amount))), 1.0f});
                break;
            case terrain::EventType::IslandCollapsed:
                note("ground collapsed: " + std::to_string(static_cast<int>(e.amount)) + " px");
                break;
            case terrain::EventType::WormDied:
                note("worm " + std::to_string(e.worm + 1) + " is out");
                break;
            case terrain::EventType::WormDrowned:
                note("worm " + std::to_string(e.worm + 1) + " drowned");
                break;
            case terrain::EventType::ProjectileLost:
                note("shot lost at sea");
                break;
            }
        }
    }

    void note(std::string line) {
        log.push_back(std::move(line));
        if (log.size() > 5) log.erase(log.begin());
    }

    void update(float dt) {
        for (Flash& f : flashes) f.life -= dt;
        for (Tracer& t : tracers) t.life -= dt;
        for (Popup& p : popups) {
            p.life -= dt;
            p.pos.y -= 18.0f * dt;
        }
        std::erase_if(flashes, [](const Flash& f) { return f.life <= 0.0f; });
        std::erase_if(tracers, [](const Tracer& t) { return t.life <= 0.0f; });
        std::erase_if(popups, [](const Popup& p) { return p.life <= 0.0f; });
    }

    void draw() const {
        for (const Flash& f : flashes) {
            const float k = f.life / 0.35f;
            DrawCircleV(toScreen(f.pos), (f.radius * (1.6f - 0.6f * k)) * kScale,
                        Fade(Color{255, 200, 90, 255}, 0.7f * k));
            DrawCircleV(toScreen(f.pos), f.radius * kScale * 0.6f * k, Fade(WHITE, k));
        }
        for (const Tracer& t : tracers) DrawLineEx(toScreen(t.from), toScreen(t.to), 2.0f, Fade(YELLOW, t.life / 0.15f));
        for (const Popup& p : popups) {
            const Vector2 s = toScreen(p.pos);
            DrawText(p.text.c_str(), static_cast<int>(s.x) - 8, static_cast<int>(s.y) - 40, 20,
                     Fade(Color{255, 80, 80, 255}, std::min(1.0f, p.life * 2.0f)));
        }
    }
};

void drawBackground(float time) {
    const int w = GetScreenWidth();
    const int h = GetScreenHeight();
    DrawRectangleGradientV(0, 0, w, h, Color{70, 120, 190, 255}, Color{190, 215, 235, 255});
    // Distant hills, drawn procedurally as vertical strips.
    for (int x = 0; x < w; x += 4) {
        const float fx = static_cast<float>(x);
        const float hill = 0.55f * static_cast<float>(h) - 40.0f * std::sin(fx * 0.004f + 1.3f) -
                           22.0f * std::sin(fx * 0.011f + time * 0.02f);
        DrawRectangle(x, static_cast<int>(hill), 4, h - static_cast<int>(hill), Color{120, 150, 185, 255});
    }
}

void drawSea(float time) {
    const int w = GetScreenWidth();
    const float top = (static_cast<float>(kMapHeight) - 5.0f) * kScale;
    for (int x = 0; x < w; x += 4) {
        const float wave = 3.0f * std::sin(static_cast<float>(x) * 0.03f + time * 2.0f);
        DrawRectangle(x, static_cast<int>(top + wave), 4, GetScreenHeight(), Color{30, 70, 140, 200});
    }
}

void drawWorld(const terrain::World& world, float time) {
    for (const terrain::DebrisParticle& d : world.debris().particles()) {
        DrawRectangle(static_cast<int>(std::floor(d.pos.x) * kScale), static_cast<int>(std::floor(d.pos.y) * kScale),
                      static_cast<int>(kScale), static_cast<int>(kScale), toColor(terrain::Painter::debrisColour(d.shade)));
    }

    const auto& worms = world.worms();
    for (std::size_t i = 0; i < worms.size(); ++i) {
        const terrain::Worm& w = worms[i];
        if (w.drowned) continue;
        const Vector2 c = toScreen(w.body.pos);
        const float r = w.body.radius * kScale;
        if (!w.alive) {  // gravestone
            DrawRectangleRounded({c.x - r * 0.7f, c.y - r * 1.4f, r * 1.4f, r * 2.4f}, 0.5f, 6, Color{150, 150, 160, 255});
            DrawRectangle(static_cast<int>(c.x - 1), static_cast<int>(c.y - r), 3, static_cast<int>(r), DARKGRAY);
            continue;
        }
        const Color body = i == 0 ? Color{255, 140, 170, 255} : Color{240, 170, 120, 255};
        DrawCircleV(c, r, body);
        DrawCircleLinesV(c, r, Color{90, 40, 50, 255});
        const Vector2 eye{c.x + static_cast<float>(w.facing) * r * 0.4f, c.y - r * 0.3f};
        DrawCircleV(eye, r * 0.32f, WHITE);
        DrawCircleV({eye.x + static_cast<float>(w.facing) * 1.5f, eye.y}, r * 0.16f, BLACK);

        const float hp = std::clamp(w.health / world.config().wormHealth, 0.0f, 1.0f);
        DrawRectangle(static_cast<int>(c.x - 14), static_cast<int>(c.y - r - 12), 28, 5, Color{40, 40, 40, 200});
        DrawRectangle(static_cast<int>(c.x - 14), static_cast<int>(c.y - r - 12), static_cast<int>(28 * hp), 5,
                      hp > 0.5f ? GREEN : (hp > 0.25f ? ORANGE : RED));
    }

    // Player aim and charge.
    if (!worms.empty() && worms[0].alive) {
        const Vec2 dir = world.aimDirection(0);
        const Vector2 cross = toScreen(worms[0].body.pos + dir * 22.0f);
        DrawCircleLinesV(cross, 5.0f, RED);
        DrawLineEx(toScreen(worms[0].body.pos + dir * 8.0f), cross, 1.0f, Fade(RED, 0.5f));
        if (world.charging()) {
            for (int k = 0; k < 10; ++k) {
                const float t = static_cast<float>(k) / 10.0f;
                if (t > world.charge()) break;
                DrawCircleV(toScreen(worms[0].body.pos + dir * (8.0f + t * 30.0f)), 2.0f + t * 4.0f,
                            ColorFromHSV(60.0f - 60.0f * t, 1.0f, 1.0f));
            }
        }
    }

    for (const terrain::Projectile& p : world.projectiles()) {
        const Vector2 c = toScreen(p.body.pos);
        if (p.weapon == terrain::Weapon::Grenade) {
            DrawCircleV(c, p.body.radius * kScale, Color{40, 110, 40, 255});
            const std::string fuse = std::to_string(static_cast<int>(std::ceil(p.fuseLeft)));
            DrawText(fuse.c_str(), static_cast<int>(c.x) - 4, static_cast<int>(c.y) - 26, 18, WHITE);
        } else {
            const Vec2 back = p.body.pos - terrain::normalized(p.body.vel) * 4.0f;
            DrawLineEx(toScreen(back), c, 4.0f, Color{60, 60, 70, 255});
            DrawCircleV(toScreen(back), 2.0f + std::fmod(time * 30.0f, 2.0f), ORANGE);
        }
    }
}

void drawHud(const terrain::World& world, const Effects& fx, int chunksThisFrame, std::uint64_t seed, bool overlay) {
    const terrain::WeaponSpec& spec = world.config().weapon(world.weapon());
    char line[256];
    std::snprintf(line, sizeof line, "[1-3] %s   seed %llu   %d fps", std::string(spec.name).c_str(),
                  static_cast<unsigned long long>(seed), GetFPS());
    DrawText(line, 12, 10, 20, WHITE);
    std::snprintf(line, sizeof line, "terrain %d px   debris %zu   chunks uploaded %d   %s", world.terrain().countSolid(),
                  world.debris().size(), chunksThisFrame, overlay ? "[F1 chunk overlay on]" : "");
    DrawText(line, 12, 34, 16, Color{230, 240, 255, 255});

    // Wind gauge: centred bar, filled towards the wind direction.
    const int cx = GetScreenWidth() / 2;
    DrawRectangle(cx - 100, 12, 200, 12, Fade(BLACK, 0.4f));
    const float k = world.wind() / world.config().maxWind;
    const int fill = static_cast<int>(std::abs(k) * 98.0f);
    DrawRectangle(k >= 0.0f ? cx : cx - fill, 13, fill, 10, Color{120, 200, 255, 255});
    DrawText("WIND", cx - 20, 28, 14, WHITE);

    int y = 60;
    for (const std::string& entry : fx.log) {
        DrawText(entry.c_str(), 12, y, 16, Color{255, 240, 200, 255});
        y += 18;
    }
    if (!world.worms().empty() && !world.worms()[0].alive) {
        DrawText("You're out!  Press R for a new island.", GetScreenWidth() / 2 - 200, GetScreenHeight() / 2 - 20, 24, WHITE);
    }
    DrawText("A/D move  W/S aim  Space fire (hold)  Enter jump  LMB blast  RMB dirt  N wind  R new map  F1 chunks",
             12, GetScreenHeight() - 24, 16, Color{240, 240, 240, 220});
}

// Scripted input for --frames runs: walk, aim, fire every weapon, and
// blast and paint the map so the screenshot shows all the systems at work.
terrain::PlayerInput scriptedInput(int frame) {
    terrain::PlayerInput in;
    const int phase = frame % 240;
    in.move = phase < 40 ? 1 : 0;
    in.aim = phase >= 40 && phase < 55 ? 1 : 0;
    in.fire = phase >= 60 && phase < 90;
    if (phase == 0) in.selectWeapon = (frame / 240) % terrain::kWeaponCount;
    in.jump = phase == 200;
    return in;
}

// Owns the raylib window. Declared before anything holding GPU resources, so
// those are released while the GL context still exists.
struct Window {
    Window(int width, int height, const char* title) {
        SetConfigFlags(FLAG_MSAA_4X_HINT | FLAG_VSYNC_HINT);
        InitWindow(width, height, title);
        if (!IsWindowReady()) throw std::runtime_error("could not open a window");
    }
    ~Window() { CloseWindow(); }
    Window(const Window&) = delete;
    Window& operator=(const Window&) = delete;
};

int run(const Options& opts) {
    const Window window(static_cast<int>(kMapWidth * kScale), static_cast<int>(kMapHeight * kScale),
                        "051 - Destructible Pixel Terrain");
    SetExitKey(KEY_ESCAPE);
    if (opts.frames > 0) SetTargetFPS(0);

    std::uint64_t seed = opts.seed;
    std::unique_ptr<terrain::World> world = makeWorld(seed);
    TerrainRenderer renderer(kMapWidth, kMapHeight, seed);
    terrain::FixedStepper stepper(kTick, kMaxTicksPerFrame);
    terrain::Rng scriptRng(seed ^ 0xD15EA5EULL);
    Effects fx;
    bool overlay = false;
    float visualTime = 0.0f;
    int totalChunks = 0;

    for (int frame = 0; !WindowShouldClose(); ++frame) {
        if (opts.frames > 0 && frame >= opts.frames) break;
        const bool scripted = opts.frames > 0;
        const float frameDt = scripted ? static_cast<float>(kTick * 2.0) : GetFrameTime();
        visualTime += frameDt;

        terrain::PlayerInput input;
        if (scripted) {
            input = scriptedInput(frame);
            if (frame % 45 == 20) {
                world->explode({scriptRng.uniform(40.0f, 600.0f), scriptRng.uniform(150.0f, 330.0f)},
                               scriptRng.uniform(10.0f, 26.0f), 15.0f, 180.0f);
            }
            if (frame % 90 == 60) world->paint({scriptRng.uniform(60.0f, 580.0f), scriptRng.uniform(40.0f, 120.0f)}, 7.0f);
        } else {
            if (IsKeyPressed(KEY_R)) {
                seed += 1;
                world = makeWorld(seed);
                fx = Effects{};
            }
            if (IsKeyPressed(KEY_N)) world->randomizeWind();
            if (IsKeyPressed(KEY_F1)) overlay = !overlay;
            input.move = (IsKeyDown(KEY_D) || IsKeyDown(KEY_RIGHT) ? 1 : 0) - (IsKeyDown(KEY_A) || IsKeyDown(KEY_LEFT) ? 1 : 0);
            input.aim = (IsKeyDown(KEY_W) || IsKeyDown(KEY_UP) ? 1 : 0) - (IsKeyDown(KEY_S) || IsKeyDown(KEY_DOWN) ? 1 : 0);
            input.fire = IsKeyDown(KEY_SPACE);
            input.jump = IsKeyPressed(KEY_ENTER);
            for (int k = 0; k < terrain::kWeaponCount; ++k) {
                if (IsKeyPressed(KEY_ONE + k)) input.selectWeapon = k;
            }
            const Vector2 mouse = GetMousePosition();
            const Vec2 at{mouse.x / kScale, mouse.y / kScale};
            if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) world->explode(at, 20.0f, 30.0f, 220.0f);
            if (IsMouseButtonDown(MOUSE_BUTTON_RIGHT)) world->paint(at, 5.0f);
        }

        const int ticks = stepper.advance(frameDt);
        for (int t = 0; t < ticks; ++t) {
            world->step(static_cast<float>(stepper.step()), input);
            input.jump = false;  // one-shot inputs apply to the first tick only
            input.selectWeapon = -1;
        }
        fx.absorb(world->takeEvents());
        fx.update(frameDt);
        const int chunks = renderer.sync(world->terrain());
        totalChunks += chunks;

        BeginDrawing();
        drawBackground(visualTime);
        renderer.draw(kScale);
        drawWorld(*world, visualTime);
        drawSea(visualTime);
        fx.draw();
        if (overlay) renderer.drawChunkOverlay(kScale, frameDt);
        drawHud(*world, fx, chunks, seed, overlay);
        EndDrawing();
        if (scripted && frame == opts.frames - 1 && !opts.screenshot.empty()) TakeScreenshot(opts.screenshot.c_str());
    }

    if (opts.frames > 0) {
        int alive = 0;
        for (const terrain::Worm& w : world->worms()) alive += w.alive ? 1 : 0;
        std::printf("frames=%d sim_time=%.2fs terrain_px=%d debris=%zu worms_alive=%d chunks_uploaded=%d hash=%016llx\n",
                    opts.frames, world->time(), world->terrain().countSolid(), world->debris().size(), alive, totalChunks,
                    static_cast<unsigned long long>(world->hash()));
    }
    return EXIT_SUCCESS;
}

} // namespace

int main(int argc, char** argv) {
    try {
        return run(parseArgs(argc, argv));
    } catch (const std::exception& e) {
        std::fprintf(stderr, "terrain_demo: %s\n%s\n", e.what(), kUsage.data());
        return EXIT_FAILURE;
    }
}
