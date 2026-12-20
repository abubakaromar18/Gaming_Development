#pragma once

#include "core/ProceduralArt.hpp"
#include "core/SpriteBatcher.hpp"

#include <SDL.h>

#include <memory>
#include <span>
#include <vector>

namespace sb::platform {

struct TextureDeleter {
    void operator()(SDL_Texture* t) const { SDL_DestroyTexture(t); }
};
using TexturePtr = std::unique_ptr<SDL_Texture, TextureDeleter>;

// The only code that knows about SDL: uploads the core's images as textures
// and replays a FrameGeometry as one SDL_RenderGeometryRaw call per batch.
class SdlSpriteRenderer {
public:
    // Uploads images in order, so image i becomes TextureId i.
    // Throws std::runtime_error if SDL can't create or fill a texture.
    SdlSpriteRenderer(SDL_Renderer* renderer, std::span<const Image> images);

    // Issues the frame's draw calls. Returns how many were submitted to SDL.
    // Throws std::runtime_error on an SDL failure or an unknown texture id.
    std::size_t draw(const FrameGeometry& frame, std::span<const std::uint32_t> quadIndices);

private:
    SDL_Renderer* renderer_;
    std::vector<TexturePtr> textures_;
};

} // namespace sb::platform
