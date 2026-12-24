#pragma once

#include <SDL.h>

#include <filesystem>
#include <span>
#include <vector>

#include "core/BmFont.hpp"
#include "core/Image.hpp"
#include "core/TextEffects.hpp"
#include "core/TextLayout.hpp"

namespace bmf {

// Owns one SDL texture per font page and draws laid-out glyphs with one
// SDL_RenderGeometry call per page (per pass), tinting through vertex colors.
class SdlTextRenderer {
public:
    // Creates textures from in-memory atlas pages (the procedural font).
    SdlTextRenderer(SDL_Renderer* renderer, const Font& font, std::span<const Image> pages);
    // Loads the font's page files next to `fontDir`. Pages must be BMP, since core
    // SDL2 has no PNG decoder; pages without alpha use their red channel as coverage.
    SdlTextRenderer(SDL_Renderer* renderer, const Font& font, const std::filesystem::path& fontDir);
    ~SdlTextRenderer();

    SdlTextRenderer(const SdlTextRenderer&) = delete;
    SdlTextRenderer& operator=(const SdlTextRenderer&) = delete;

    struct DrawOptions {
        float originX = 0;
        float originY = 0;
        const Typewriter* typewriter = nullptr;  // null = everything visible
        bool shadow = true;
        float shadowOffset = 2;
    };

    // Returns the number of draw calls issued.
    int draw(std::span<const PlacedGlyph> glyphs, const DrawOptions& options);

private:
    void appendQuad(int page, const PlacedGlyph& g, float x, float y, SDL_Color color);
    void flush(int& drawCalls);

    SDL_Renderer* renderer_;
    float invW_;
    float invH_;
    std::vector<SDL_Texture*> pages_;
    std::vector<std::vector<SDL_Vertex>> vertices_;  // per page, reused every frame
    std::vector<std::vector<int>> indices_;
};

} // namespace bmf
