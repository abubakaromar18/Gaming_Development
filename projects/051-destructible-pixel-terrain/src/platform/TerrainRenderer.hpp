#pragma once

#include <cstdint>
#include <vector>

#include "core/Painter.hpp"
#include "core/TerrainMask.hpp"
#include "raylib.h"

// Keeps a GPU texture in sync with the terrain bitmask.
//
// The full map is painted once; after that, only the 64×64 chunks the mask
// reports as dirty are recoloured on the CPU and patched into the texture
// with UpdateTextureRec. A crater touches a handful of chunks, so a frame
// uploads a few kilobytes instead of the whole 900 KB image.
class TerrainRenderer {
public:
    // Requires an open raylib window (it creates a texture).
    TerrainRenderer(int width, int height, std::uint64_t paintSeed);
    ~TerrainRenderer();
    TerrainRenderer(const TerrainRenderer&) = delete;
    TerrainRenderer& operator=(const TerrainRenderer&) = delete;

    // Repaints and uploads the mask's dirty chunks; returns how many.
    int sync(terrain::TerrainMask& mask);

    void draw(float scale) const;

    // Outlines recently uploaded chunks, fading out (the F1 debug view).
    void drawChunkOverlay(float scale, float dt);

private:
    struct Flash {
        terrain::IRect rect;
        float life;
    };

    Texture2D texture_{};
    int width_;
    int height_;
    terrain::Painter painter_;
    std::vector<terrain::Rgba> staging_;
    std::vector<Flash> flashes_;
};
