#pragma once

#include <span>
#include <string_view>

#include "core/ParticleSystem.hpp"
#include "raylib.h"

namespace demo {

struct HudInfo {
    std::span<const std::string_view> presetNames;
    std::size_t selectedPreset = 0;
    float timeScale = 1.0f;
    bool paused = false;
};

// Read-only view of the simulation: draws particles and the stats overlay.
// Owns the one procedurally generated texture (a soft radial dot), so it must
// be created after InitWindow() and destroyed before CloseWindow().
class Renderer {
public:
    Renderer();
    ~Renderer();
    Renderer(const Renderer&) = delete;
    Renderer& operator=(const Renderer&) = delete;

    void drawParticles(const fx::ParticleSystem& system) const;
    void drawHud(const fx::ParticleStats& stats, const HudInfo& info) const;

private:
    Texture2D dot_{};
};

} // namespace demo
