// SDL2 demo: a dialogue box with rich text, typewriter reveal and effects,
// plus a kerning showcase and a fallback-glyph page.
//
// The platform layer owns the window, the clock, input and file I/O. Every
// decision about where a glyph goes is made by the core.

#include <SDL.h>

#include <algorithm>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <optional>
#include <sstream>
#include <string>
#include <string_view>

#include "core/BmFont.hpp"
#include "core/PixelFont.hpp"
#include "core/RichText.hpp"
#include "core/TextEffects.hpp"
#include "core/TextLayout.hpp"
#include "platform/SdlTextRenderer.hpp"

namespace {

constexpr int kWindowW = 960;
constexpr int kWindowH = 540;
constexpr float kBoxMargin = 32.0f;
constexpr float kBoxPadding = 20.0f;
constexpr float kCharsPerSecond = 30.0f;

constexpr std::array<std::string_view, 3> kScenes = {
    "[color=gold]Old Wizard:[/color] Welcome, traveller\u2026[pause=0.5] The [color=cyan][wave]Crystal "
    "Caves[/wave][/color] lie beyond the river. Bring me [color=#ff6060]three red gems[/color] and I'll forge you a "
    "blade worthy of a hero.[pause=0.4]\n[shake][color=#ff9050]Hurry![/color][/shake] The bridge won't hold "
    "much longer \u2014 I can hear it creaking.",

    "[scale=2]To Tomorrow. LT Ty Yo P. F, r.[/scale]\n"
    "Auto-kerning pulls open pairs together by one pixel while ink stays one pixel apart. Toggle it with K and "
    "watch \"To\", \"LT\" and \"Ty\" shift. Caf\u00e9 \u2665 UTF-8 works too.",

    "[scale=3][rainbow]LEVEL UP![/rainbow][/scale]\n"
    "[color=green]HP[/color] 120 \u2192 150   [color=blue]MP[/color] 40 \u2192 55\n"
    "Glyphs the font lacks (the arrows above) fall back to '?' and are counted in the title bar. Bad tags such "
    "as [blink] are shown as text so a typo is visible, not fatal.",
};

struct Args {
    std::optional<std::filesystem::path> fontPath;
    int pixelScale = 2;
    int frames = 0;  // > 0: scripted run with a fixed dt, then exit
    bool software = false;
    std::optional<std::string> screenshot;
    int scene = 0;
};

std::optional<Args> parseArgs(int argc, char** argv) {
    Args args;
    for (int i = 1; i < argc; ++i) {
        const std::string_view a = argv[i];
        auto next = [&]() -> const char* { return i + 1 < argc ? argv[++i] : nullptr; };
        if (a == "--font") {
            const char* v = next();
            if (!v) return std::nullopt;
            args.fontPath = v;
        } else if (a == "--scale") {
            const char* v = next();
            if (!v) return std::nullopt;
            args.pixelScale = std::atoi(v);
        } else if (a == "--frames") {
            const char* v = next();
            if (!v) return std::nullopt;
            args.frames = std::atoi(v);
        } else if (a == "--scene") {
            const char* v = next();
            if (!v) return std::nullopt;
            args.scene = std::atoi(v) - 1;
            if (args.scene < 0 || args.scene >= static_cast<int>(kScenes.size())) return std::nullopt;
        } else if (a == "--screenshot") {
            const char* v = next();
            if (!v) return std::nullopt;
            args.screenshot = v;
        } else if (a == "--software") {
            args.software = true;
        } else {
            return std::nullopt;
        }
    }
    return args;
}

std::string readFile(const std::filesystem::path& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot open " + path.string());
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

const char* alignName(bmf::Align a) {
    switch (a) {
    case bmf::Align::Left: return "left";
    case bmf::Align::Center: return "center";
    case bmf::Align::Right: return "right";
    }
    return "?";
}

// Everything that changes when the scene or a layout option changes.
class TextScene {
public:
    TextScene(const bmf::Font& font, std::string_view markup) : font_(font) { setMarkup(markup); }

    void setMarkup(std::string_view markup) {
        rich_ = bmf::parseRichText(markup);
        typewriter_.emplace(rich_.chars, kCharsPerSecond, rich_.trailingPause);
        for (const bmf::Diagnostic& d : rich_.diagnostics) {
            std::cerr << "markup @" << d.offset << ": " << d.message << '\n';
        }
        relayout();
    }

    void relayout() { layout_ = bmf::layoutText(font_, rich_.chars, options_); }

    bmf::LayoutOptions& options() { return options_; }
    bmf::Typewriter& typewriter() { return *typewriter_; }
    const bmf::TextLayout& layout() const { return layout_; }

private:
    const bmf::Font& font_;
    bmf::RichText rich_;
    std::optional<bmf::Typewriter> typewriter_;
    bmf::LayoutOptions options_;
    bmf::TextLayout layout_;
};

void drawDebug(SDL_Renderer* r, const bmf::TextLayout& layout, float ox, float oy, float wrap) {
    SDL_SetRenderDrawColor(r, 255, 80, 200, 160);
    for (const bmf::LineInfo& line : layout.lines) {
        const SDL_FRect box{ox + line.x, oy + line.top, line.width, line.height};
        SDL_RenderDrawRectF(r, &box);
        SDL_RenderDrawLineF(r, ox + line.x, oy + line.baseline, ox + line.x + line.width, oy + line.baseline);
    }
    SDL_SetRenderDrawColor(r, 80, 200, 255, 160);
    SDL_RenderDrawLineF(r, ox + wrap, oy - 8, ox + wrap, oy + layout.height + 8);
}

bool saveScreenshot(SDL_Renderer* r, const std::string& path) {
    int w = 0, h = 0;
    SDL_GetRendererOutputSize(r, &w, &h);
    SDL_Surface* shot = SDL_CreateRGBSurfaceWithFormat(0, w, h, 32, SDL_PIXELFORMAT_ARGB8888);
    if (!shot) return false;
    const bool ok = SDL_RenderReadPixels(r, nullptr, SDL_PIXELFORMAT_ARGB8888, shot->pixels, shot->pitch) == 0 &&
                    SDL_SaveBMP(shot, path.c_str()) == 0;
    SDL_FreeSurface(shot);
    return ok;
}

int run(const Args& args) {
    // Font: either a BMFont file from disk, or the procedural pixel font pushed
    // through the same text loader so both paths exercise parseBmFont.
    bmf::Font font;
    std::optional<bmf::GeneratedFont> generated;
    if (args.fontPath) {
        font = bmf::parseBmFont(readFile(*args.fontPath));
    } else {
        bmf::PixelFontOptions options;
        options.scale = args.pixelScale;
        generated = bmf::generatePixelFont(options);
        font = bmf::parseBmFont(bmf::serializeBmFont(generated->font));
    }

    if (SDL_Init(SDL_INIT_VIDEO) != 0) throw std::runtime_error(std::string("SDL_Init: ") + SDL_GetError());
    SDL_Window* window = SDL_CreateWindow("Bitmap Font Renderer", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                                          kWindowW, kWindowH, args.frames > 0 ? SDL_WINDOW_HIDDEN : 0);
    if (!window) throw std::runtime_error(std::string("SDL_CreateWindow: ") + SDL_GetError());
    const Uint32 flags = args.software ? SDL_RENDERER_SOFTWARE : (SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC);
    SDL_Renderer* renderer = SDL_CreateRenderer(window, -1, flags);
    if (!renderer) renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_SOFTWARE);
    if (!renderer) throw std::runtime_error(std::string("SDL_CreateRenderer: ") + SDL_GetError());
    SDL_SetRenderDrawBlendMode(renderer, SDL_BLENDMODE_BLEND);

    int exitCode = 0;
    {
        std::unique_ptr<bmf::SdlTextRenderer> text;
        if (generated) {
            text = std::make_unique<bmf::SdlTextRenderer>(renderer, font, std::span<const bmf::Image>(&generated->atlas, 1));
        } else {
            text = std::make_unique<bmf::SdlTextRenderer>(renderer, font, args.fontPath->parent_path());
        }

        int sceneIndex = args.scene;
        TextScene scene(font, kScenes[static_cast<std::size_t>(sceneIndex)]);
        float wrap = kWindowW - 2 * (kBoxMargin + kBoxPadding);
        scene.options().maxWidth = wrap;
        scene.relayout();

        bmf::EffectParams effects;
        effects.waveAmplitude = static_cast<float>(font.lineHeight) * 0.12f;
        effects.shakeAmplitude = static_cast<float>(std::max(1, font.lineHeight / 12));
        bool debug = false;
        bool shadow = true;
        double time = 0.0;
        Uint64 last = SDL_GetPerformanceCounter();
        int drawCalls = 0;

        for (int frame = 0; args.frames == 0 || frame < args.frames; ++frame) {
            SDL_Event e;
            bool quit = false;
            bool changed = false;
            while (SDL_PollEvent(&e)) {
                if (e.type == SDL_QUIT) quit = true;
                if (e.type != SDL_KEYDOWN) continue;
                switch (e.key.keysym.sym) {
                case SDLK_ESCAPE: quit = true; break;
                case SDLK_SPACE:
                    if (scene.typewriter().finished()) scene.typewriter().restart(); else scene.typewriter().skip();
                    break;
                case SDLK_LEFT: wrap = std::max(48.0f, wrap - 16.0f); changed = true; break;
                case SDLK_RIGHT: wrap = std::min(kWindowW - 2 * (kBoxMargin + kBoxPadding), wrap + 16.0f); changed = true; break;
                case SDLK_a:
                    scene.options().align = static_cast<bmf::Align>((static_cast<int>(scene.options().align) + 1) % 3);
                    changed = true;
                    break;
                case SDLK_k: scene.options().kerning = !scene.options().kerning; changed = true; break;
                case SDLK_d: debug = !debug; break;
                case SDLK_s: shadow = !shadow; break;
                case SDLK_1: case SDLK_2: case SDLK_3:
                    sceneIndex = static_cast<int>(e.key.keysym.sym - SDLK_1);
                    scene.setMarkup(kScenes[static_cast<std::size_t>(sceneIndex)]);
                    break;
                default: break;
                }
            }
            if (quit) break;
            if (changed) {
                scene.options().maxWidth = wrap;
                scene.relayout();
            }

            // The only clock read in the program; the core just receives dt.
            const Uint64 now = SDL_GetPerformanceCounter();
            const double measured = static_cast<double>(now - last) / static_cast<double>(SDL_GetPerformanceFrequency());
            last = now;
            const double dt = args.frames > 0 ? 1.0 / 60.0 : std::min(measured, 0.1);
            time += dt;
            scene.typewriter().update(dt);

            const bmf::TextLayout& layout = scene.layout();
            const float boxH = layout.height + 2 * kBoxPadding;
            const SDL_FRect box{kBoxMargin, kWindowH - kBoxMargin - boxH, kWindowW - 2 * kBoxMargin, boxH};
            const float ox = box.x + kBoxPadding;
            const float oy = box.y + kBoxPadding;

            SDL_SetRenderDrawColor(renderer, 24, 26, 40, 255);
            SDL_RenderClear(renderer);
            SDL_SetRenderDrawColor(renderer, 12, 14, 30, 230);
            SDL_RenderFillRectF(renderer, &box);
            SDL_SetRenderDrawColor(renderer, 200, 200, 230, 255);
            SDL_RenderDrawRectF(renderer, &box);

            const auto animated = bmf::applyEffects(layout.glyphs, time, effects);
            bmf::SdlTextRenderer::DrawOptions draw;
            draw.originX = ox;
            draw.originY = oy;
            draw.typewriter = &scene.typewriter();
            draw.shadow = shadow;
            draw.shadowOffset = static_cast<float>(std::max(1, font.lineHeight / 20));
            drawCalls = text->draw(animated, draw);
            if (debug) drawDebug(renderer, layout, ox, oy, wrap);

            // Capture before presenting: the back buffer is undefined afterwards.
            const bool lastFrame = args.frames > 0 && frame == args.frames - 1;
            if (lastFrame && args.screenshot && !saveScreenshot(renderer, *args.screenshot)) {
                std::cerr << "screenshot failed: " << SDL_GetError() << '\n';
                exitCode = 1;
            }
            SDL_RenderPresent(renderer);

            if (frame % 15 == 0) {
                std::ostringstream title;
                title << "scene " << sceneIndex + 1 << " | wrap=" << wrap << " align=" << alignName(scene.options().align)
                      << " kerning=" << (scene.options().kerning ? "on" : "off") << " | lines=" << layout.lines.size()
                      << " glyphs=" << layout.glyphs.size() << " missing=" << layout.missingGlyphs
                      << " | draw calls=" << drawCalls;
                SDL_SetWindowTitle(window, title.str().c_str());
            }
        }

        if (args.frames > 0) {
            const bmf::TextLayout& layout = scene.layout();
            std::cout << "scene " << sceneIndex + 1 << ": " << layout.lines.size() << " lines, " << layout.glyphs.size()
                      << " glyphs, " << layout.missingGlyphs << " missing, " << font.kerning.size()
                      << " kerning pairs, " << drawCalls << " draw calls, typewriter "
                      << (scene.typewriter().finished() ? "finished" : "running") << " at t=" << time << "s\n";
        }
    }

    SDL_DestroyRenderer(renderer);
    SDL_DestroyWindow(window);
    SDL_Quit();
    return exitCode;
}

} // namespace

int main(int argc, char** argv) {
    const auto args = parseArgs(argc, argv);
    if (!args) {
        std::cerr << "usage: bitmap_font_demo [--font file.fnt] [--scale N] [--scene 1-3] [--frames N] "
                     "[--screenshot out.bmp] [--software]\n";
        return 2;
    }
    try {
        return run(*args);
    } catch (const bmf::BmFontParseError& e) {
        std::cerr << "font error: " << e.what() << '\n';
    } catch (const std::exception& e) {
        std::cerr << "error: " << e.what() << '\n';
    }
    SDL_Quit();
    return 1;
}
