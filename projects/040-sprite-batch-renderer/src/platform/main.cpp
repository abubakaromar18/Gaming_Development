// Interactive SDL2 demo: thousands of rotating, tinted sprites across three
// layers and blend modes, with live switching between sort modes, separate
// textures vs an atlas, and culling, so the draw-call cost of each choice is
// visible in the window title.

#include "core/ArtLibrary.hpp"
#include "core/Camera2D.hpp"
#include "core/DemoScene.hpp"
#include "core/SpriteBatcher.hpp"
#include "platform/SdlSpriteRenderer.hpp"

#include <SDL.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>

namespace {

using namespace sb;

constexpr int kWindowWidth = 1280;
constexpr int kWindowHeight = 720;
constexpr int kArtCellSize = 64;
constexpr float kPanSpeed = 900.0f;     // screen pixels per second
constexpr float kMaxFrameDt = 0.1f;     // clamp long stalls (window drags, breakpoints)
constexpr double kTitleInterval = 0.5;  // seconds between title refreshes

struct Options {
    std::uint32_t sprites = 3000;
    std::uint64_t seed = 1;
    long frames = 0;  // 0 = run until closed
    SortMode sortMode = SortMode::Texture;
    TextureMode textureMode = TextureMode::Atlas;
    bool software = false;
};

void printUsage() {
    std::puts(
        "usage: sprite_batch_demo [options]\n"
        "  --sprites N      movers to spawn (default 3000)\n"
        "  --seed S         scene RNG seed (default 1)\n"
        "  --sort MODE      submission | texture | back-to-front | front-to-back\n"
        "  --textures MODE  separate | atlas\n"
        "  --frames N       quit after N frames and print stats\n"
        "  --software       use SDL's software renderer\n"
        "keys: 1-4 sort mode, T textures, C culling, R radix/std sort,\n"
        "      +/- sprite count, WASD/arrows pan, Q/E zoom, Esc quit");
}

unsigned long long parseNumber(std::string_view flag, const char* text) {
    char* end = nullptr;
    const unsigned long long value = std::strtoull(text, &end, 10);
    if (end == text || *end != '\0') {
        throw std::invalid_argument(std::string(flag) + " expects a number");
    }
    return value;
}

SortMode parseSortMode(std::string_view text) {
    for (std::size_t i = 0; i < kSortModeCount; ++i) {
        const auto mode = static_cast<SortMode>(i);
        if (toString(mode) == text) {
            return mode;
        }
    }
    throw std::invalid_argument("unknown sort mode: " + std::string(text));
}

Options parseOptions(int argc, char* argv[]) {
    Options opt;
    for (int i = 1; i < argc; ++i) {
        const std::string_view arg = argv[i];
        const auto value = [&]() -> const char* {
            if (i + 1 >= argc) {
                throw std::invalid_argument(std::string(arg) + " needs a value");
            }
            return argv[++i];
        };
        if (arg == "--sprites") {
            opt.sprites = static_cast<std::uint32_t>(
                std::min<unsigned long long>(parseNumber(arg, value()), DemoConfig::kMaxSprites));
        } else if (arg == "--seed") {
            opt.seed = parseNumber(arg, value());
        } else if (arg == "--frames") {
            opt.frames = static_cast<long>(parseNumber(arg, value()));
        } else if (arg == "--sort") {
            opt.sortMode = parseSortMode(value());
        } else if (arg == "--textures") {
            const std::string_view mode = value();
            if (mode != "separate" && mode != "atlas") {
                throw std::invalid_argument("--textures expects separate or atlas");
            }
            opt.textureMode = mode == "atlas" ? TextureMode::Atlas : TextureMode::Separate;
        } else if (arg == "--software") {
            opt.software = true;
        } else if (arg == "--help" || arg == "-h") {
            printUsage();
            std::exit(EXIT_SUCCESS);
        } else {
            throw std::invalid_argument("unknown option: " + std::string(arg));
        }
    }
    return opt;
}

struct SdlSession {
    SdlSession() {
        if (SDL_Init(SDL_INIT_VIDEO) != 0) {
            throw std::runtime_error(std::string("SDL_Init: ") + SDL_GetError());
        }
    }
    ~SdlSession() { SDL_Quit(); }
    SdlSession(const SdlSession&) = delete;
    SdlSession& operator=(const SdlSession&) = delete;
};

struct WindowDeleter {
    void operator()(SDL_Window* w) const { SDL_DestroyWindow(w); }
};
struct RendererDeleter {
    void operator()(SDL_Renderer* r) const { SDL_DestroyRenderer(r); }
};

std::string statsLine(const FrameGeometry& frame, const BatcherConfig& cfg, TextureMode textures,
                      double buildMs, double fps) {
    const BatchStats& s = frame.stats;
    char buf[320];
    std::snprintf(buf, sizeof buf,
                  "sort=%s textures=%s cull=%s algo=%s | sprites=%u drawn=%u culled=%u | "
                  "draw calls=%u (breaks tex=%u blend=%u cap=%u) | build %.2f ms | %.0f fps",
                  std::string(toString(cfg.sortMode)).c_str(), std::string(toString(textures)).c_str(),
                  cfg.culling ? "on" : "off", cfg.algorithm == SortAlgorithm::Radix ? "radix" : "std",
                  s.submitted, s.drawn, s.culled, s.batches, s.breakCount(BatchBreak::Texture),
                  s.breakCount(BatchBreak::Blend), s.breakCount(BatchBreak::Capacity), buildMs, fps);
    return buf;
}

int run(const Options& opt) {
    SdlSession session;
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "linear");

    std::unique_ptr<SDL_Window, WindowDeleter> window{
        SDL_CreateWindow("Sprite Batch Renderer", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                         kWindowWidth, kWindowHeight, SDL_WINDOW_RESIZABLE | SDL_WINDOW_ALLOW_HIGHDPI)};
    if (!window) {
        throw std::runtime_error(std::string("SDL_CreateWindow: ") + SDL_GetError());
    }
    const Uint32 flags = opt.software ? SDL_RENDERER_SOFTWARE : SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC;
    std::unique_ptr<SDL_Renderer, RendererDeleter> renderer{SDL_CreateRenderer(window.get(), -1, flags)};
    if (!renderer) {
        renderer.reset(SDL_CreateRenderer(window.get(), -1, SDL_RENDERER_SOFTWARE));
    }
    if (!renderer) {
        throw std::runtime_error(std::string("SDL_CreateRenderer: ") + SDL_GetError());
    }

    const ArtLibrary art(kArtCellSize);
    platform::SdlSpriteRenderer spriteRenderer(renderer.get(), art.images());

    DemoConfig sceneConfig;
    sceneConfig.spriteCount = opt.sprites;
    sceneConfig.seed = opt.seed;
    DemoScene scene(sceneConfig);

    BatcherConfig batcherConfig;
    batcherConfig.sortMode = opt.sortMode;
    SpriteBatcher batcher(batcherConfig);
    TextureMode textureMode = opt.textureMode;

    int outW = 0;
    int outH = 0;
    SDL_GetRendererOutputSize(renderer.get(), &outW, &outH);
    Camera2D camera({static_cast<float>(outW), static_cast<float>(outH)},
                    scene.worldSize() * 0.5f, 0.5f);

    const double freq = static_cast<double>(SDL_GetPerformanceFrequency());
    const Uint64 start = SDL_GetPerformanceCounter();
    Uint64 previous = start;
    double titleTimer = 0.0;
    double buildMsAccum = 0.0;
    long framesSinceTitle = 0;
    long frameCount = 0;
    bool running = true;

    while (running) {
        SDL_Event event;
        while (SDL_PollEvent(&event)) {
            if (event.type == SDL_QUIT) {
                running = false;
            } else if (event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_SIZE_CHANGED) {
                SDL_GetRendererOutputSize(renderer.get(), &outW, &outH);
                camera.setViewportSize({static_cast<float>(std::max(outW, 1)), static_cast<float>(std::max(outH, 1))});
            } else if (event.type == SDL_KEYDOWN && event.key.repeat == 0) {
                BatcherConfig cfg = batcher.config();
                switch (event.key.keysym.sym) {
                    case SDLK_ESCAPE: running = false; break;
                    case SDLK_1: cfg.sortMode = SortMode::Submission; break;
                    case SDLK_2: cfg.sortMode = SortMode::Texture; break;
                    case SDLK_3: cfg.sortMode = SortMode::BackToFront; break;
                    case SDLK_4: cfg.sortMode = SortMode::FrontToBack; break;
                    case SDLK_c: cfg.culling = !cfg.culling; break;
                    case SDLK_r:
                        cfg.algorithm = cfg.algorithm == SortAlgorithm::Radix ? SortAlgorithm::StdStable
                                                                               : SortAlgorithm::Radix;
                        break;
                    case SDLK_t:
                        textureMode = textureMode == TextureMode::Atlas ? TextureMode::Separate : TextureMode::Atlas;
                        break;
                    case SDLK_EQUALS:
                    case SDLK_KP_PLUS:
                        scene.setSpriteCount(std::min<std::uint32_t>(
                            std::max<std::uint32_t>(scene.spriteCount() * 2, 1), DemoConfig::kMaxSprites));
                        break;
                    case SDLK_MINUS:
                    case SDLK_KP_MINUS: scene.setSpriteCount(scene.spriteCount() / 2); break;
                    default: break;
                }
                batcher.setConfig(cfg);
            }
        }

        const Uint64 now = SDL_GetPerformanceCounter();
        const double frameSeconds = static_cast<double>(now - previous) / freq;
        previous = now;
        const float dt = std::min(static_cast<float>(frameSeconds), kMaxFrameDt);

        // Camera controls read held keys so movement is smooth and dt-scaled.
        const Uint8* keys = SDL_GetKeyboardState(nullptr);
        const float pan = kPanSpeed * dt / camera.zoom();
        Vec2 center = camera.center();
        if (keys[SDL_SCANCODE_A] || keys[SDL_SCANCODE_LEFT]) center.x -= pan;
        if (keys[SDL_SCANCODE_D] || keys[SDL_SCANCODE_RIGHT]) center.x += pan;
        if (keys[SDL_SCANCODE_W] || keys[SDL_SCANCODE_UP]) center.y -= pan;
        if (keys[SDL_SCANCODE_S] || keys[SDL_SCANCODE_DOWN]) center.y += pan;
        camera.setCenter(center);
        if (keys[SDL_SCANCODE_Q]) camera.setZoom(std::max(0.1f, camera.zoom() * std::exp(-dt)));
        if (keys[SDL_SCANCODE_E]) camera.setZoom(std::min(8.0f, camera.zoom() * std::exp(dt)));

        scene.update(dt);

        const Uint64 buildStart = SDL_GetPerformanceCounter();
        batcher.begin(camera);
        scene.emit(batcher, art, textureMode);
        const FrameGeometry& frame = batcher.end();
        const double buildMs = static_cast<double>(SDL_GetPerformanceCounter() - buildStart) / freq * 1000.0;

        SDL_SetRenderDrawColor(renderer.get(), 12, 14, 20, 255);
        SDL_RenderClear(renderer.get());
        spriteRenderer.draw(frame, batcher.quadIndices());
        SDL_RenderPresent(renderer.get());

        ++frameCount;
        ++framesSinceTitle;
        buildMsAccum += buildMs;
        titleTimer += frameSeconds;
        if (titleTimer >= kTitleInterval) {
            const std::string line = statsLine(frame, batcher.config(), textureMode,
                                               buildMsAccum / static_cast<double>(framesSinceTitle),
                                               static_cast<double>(framesSinceTitle) / titleTimer);
            SDL_SetWindowTitle(window.get(), ("Sprite Batch Renderer | " + line).c_str());
            titleTimer = 0.0;
            buildMsAccum = 0.0;
            framesSinceTitle = 0;
        }
        if (opt.frames > 0 && frameCount >= opt.frames) {
            const double total = static_cast<double>(SDL_GetPerformanceCounter() - start) / freq;
            std::printf("%ld frames | %s\n", frameCount,
                        statsLine(frame, batcher.config(), textureMode, buildMs,
                                  static_cast<double>(frameCount) / total).c_str());
            running = false;
        }
    }
    return EXIT_SUCCESS;
}

} // namespace

int main(int argc, char* argv[]) {
    try {
        return run(parseOptions(argc, argv));
    } catch (const std::exception& e) {
        std::fprintf(stderr, "sprite_batch_demo: %s\n", e.what());
        return EXIT_FAILURE;
    }
}
