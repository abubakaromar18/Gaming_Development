#include "platform/TerrainRenderer.hpp"

#include <algorithm>
#include <stdexcept>

namespace {

constexpr float kFlashSeconds = 0.6f;
constexpr std::size_t kMaxFlashes = 512;

} // namespace

TerrainRenderer::TerrainRenderer(int width, int height, std::uint64_t paintSeed)
    : width_(width),
      height_(height),
      painter_(paintSeed),
      staging_(static_cast<std::size_t>(terrain::TerrainMask::kChunkSize * terrain::TerrainMask::kChunkSize)) {
    Image blank = GenImageColor(width, height, BLANK);
    texture_ = LoadTextureFromImage(blank);
    UnloadImage(blank);
    if (texture_.id == 0) throw std::runtime_error("could not create the terrain texture");
    SetTextureFilter(texture_, TEXTURE_FILTER_POINT);
}

TerrainRenderer::~TerrainRenderer() { UnloadTexture(texture_); }

int TerrainRenderer::sync(terrain::TerrainMask& mask) {
    if (mask.width() != width_ || mask.height() != height_) {
        throw std::invalid_argument("TerrainRenderer: mask size does not match the texture");
    }
    const std::vector<terrain::IRect> dirty = mask.takeDirtyRegions();
    for (const terrain::IRect r : dirty) {
        painter_.paintRegion(mask, r, staging_);
        const Rectangle dst{static_cast<float>(r.x), static_cast<float>(r.y), static_cast<float>(r.w),
                            static_cast<float>(r.h)};
        UpdateTextureRec(texture_, dst, staging_.data());
        flashes_.push_back({r, kFlashSeconds});
    }
    // Only the overlay ages flashes; keep the list bounded while it's hidden.
    if (flashes_.size() > kMaxFlashes) {
        flashes_.erase(flashes_.begin(), flashes_.end() - static_cast<std::ptrdiff_t>(kMaxFlashes));
    }
    return static_cast<int>(dirty.size());
}

void TerrainRenderer::draw(float scale) const {
    const Rectangle src{0.0f, 0.0f, static_cast<float>(width_), static_cast<float>(height_)};
    const Rectangle dst{0.0f, 0.0f, static_cast<float>(width_) * scale, static_cast<float>(height_) * scale};
    DrawTexturePro(texture_, src, dst, {0.0f, 0.0f}, 0.0f, WHITE);
}

void TerrainRenderer::drawChunkOverlay(float scale, float dt) {
    for (Flash& f : flashes_) {
        const auto alpha = static_cast<unsigned char>(255.0f * std::clamp(f.life / kFlashSeconds, 0.0f, 1.0f));
        DrawRectangleLinesEx({static_cast<float>(f.rect.x) * scale, static_cast<float>(f.rect.y) * scale,
                              static_cast<float>(f.rect.w) * scale, static_cast<float>(f.rect.h) * scale},
                             1.5f, Color{255, 220, 60, alpha});
        f.life -= dt;
    }
    std::erase_if(flashes_, [](const Flash& f) { return f.life <= 0.0f; });
}
