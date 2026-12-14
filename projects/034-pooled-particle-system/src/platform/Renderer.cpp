#include "platform/Renderer.hpp"

#include <algorithm>
#include <array>
#include <cstdio>

namespace demo {

namespace {

constexpr float kRadToDeg = 180.0f / fx::kPi;

unsigned char toByte(float v) { return static_cast<unsigned char>(std::clamp(v, 0.0f, 1.0f) * 255.0f + 0.5f); }

Color toRaylib(fx::Color4 c) { return {toByte(c.r), toByte(c.g), toByte(c.b), toByte(c.a)}; }

struct Material {
    fx::BlendMode blend = fx::BlendMode::Alpha;
    fx::ParticleShape shape = fx::ParticleShape::SoftDot;
};

} // namespace

Renderer::Renderer() {
    // A white radial falloff, tinted per particle at draw time. Generated at
    // startup, so the project ships no image files.
    Image img = GenImageGradientRadial(64, 64, 0.0f, WHITE, BLANK);
    dot_ = LoadTextureFromImage(img);
    UnloadImage(img);
    SetTextureFilter(dot_, TEXTURE_FILTER_BILINEAR);
}

Renderer::~Renderer() { UnloadTexture(dot_); }

void Renderer::drawParticles(const fx::ParticleSystem& system) const {
    std::array<Material, fx::ParticleSystem::kMaxStyles> materials{};
    for (std::size_t s = 0; s < system.styleCount(); ++s) {
        const fx::EmitterConfig& cfg = system.style(static_cast<fx::StyleId>(s));
        materials[s] = {cfg.blend, cfg.particleShape};
    }

    const fx::ConstParticleColumns p = system.pool().columns();
    const auto src = Rectangle{0.0f, 0.0f, static_cast<float>(dot_.width), static_cast<float>(dot_.height)};

    // Two passes so raylib's batcher only switches blend state twice a frame.
    // Alpha-blended smoke goes first, additive glow on top of it.
    for (const fx::BlendMode pass : {fx::BlendMode::Alpha, fx::BlendMode::Additive}) {
        BeginBlendMode(pass == fx::BlendMode::Additive ? BLEND_ADDITIVE : BLEND_ALPHA);
        for (std::size_t i = 0; i < p.x.size(); ++i) {
            const Material& m = materials[p.style[i]];
            if (m.blend != pass) continue;
            const float size = p.size[i];
            const Color color = toRaylib(p.color[i]);
            const float angle = p.rotation[i] * kRadToDeg;
            if (m.shape == fx::ParticleShape::Square) {
                DrawRectanglePro({p.x[i], p.y[i], size, size * 0.6f}, {size * 0.5f, size * 0.3f}, angle, color);
            } else {
                DrawTexturePro(dot_, src, {p.x[i], p.y[i], size, size}, {size * 0.5f, size * 0.5f}, angle, color);
            }
        }
        EndBlendMode();
    }
}

void Renderer::drawHud(const fx::ParticleStats& stats, const HudInfo& info) const {
    constexpr int x = 16;
    constexpr int barW = 320;
    constexpr int barH = 14;
    char line[160];

    DrawRectangle(8, 8, barW + 16, 132, Fade(BLACK, 0.55f));

    std::snprintf(line, sizeof line, "%d FPS   x%.2f%s", GetFPS(), static_cast<double>(info.timeScale),
                  info.paused ? "   PAUSED" : "");
    DrawText(line, x, 16, 18, RAYWHITE);

    // Pool occupancy bar with a high-water tick: the number you would watch
    // in a playtest to decide how big the pool really needs to be.
    const auto cap = static_cast<float>(stats.capacity);
    const float fill = static_cast<float>(stats.alive) / cap;
    const float high = static_cast<float>(stats.highWater) / cap;
    DrawRectangle(x, 42, barW, barH, Fade(DARKGRAY, 0.8f));
    DrawRectangle(x, 42, static_cast<int>(fill * barW), barH, fill > 0.95f ? RED : SKYBLUE);
    DrawRectangle(x + static_cast<int>(high * barW) - 1, 40, 2, barH + 4, YELLOW);

    std::snprintf(line, sizeof line, "pool %zu / %zu   high %zu", stats.alive, stats.capacity, stats.highWater);
    DrawText(line, x, 62, 16, RAYWHITE);
    std::snprintf(line, sizeof line, "dropped %llu   emitters %zu", static_cast<unsigned long long>(stats.dropped),
                  stats.activeEmitters);
    DrawText(line, x, 82, 16, stats.dropped > 0 ? ORANGE : RAYWHITE);
    DrawText("LMB play  RMB trail  1-6 preset", x, 104, 14, LIGHTGRAY);
    DrawText("Space pause  T slow-mo  C clear  F1 hud", x, 120, 14, LIGHTGRAY);

    int px = x;
    const int py = GetScreenHeight() - 28;
    for (std::size_t i = 0; i < info.presetNames.size(); ++i) {
        std::snprintf(line, sizeof line, "%zu %.*s", i + 1, static_cast<int>(info.presetNames[i].size()),
                      info.presetNames[i].data());
        const bool selected = i == info.selectedPreset;
        DrawText(line, px, py, 18, selected ? YELLOW : GRAY);
        px += MeasureText(line, 18) + 24;
    }
}

} // namespace demo
