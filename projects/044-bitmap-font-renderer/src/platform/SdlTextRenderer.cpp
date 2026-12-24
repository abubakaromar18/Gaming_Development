#include "platform/SdlTextRenderer.hpp"

#include <cmath>
#include <stdexcept>
#include <string>

namespace bmf {

namespace {

SDL_Texture* uploadPage(SDL_Renderer* renderer, const Image& image) {
    SDL_Surface* surface = SDL_CreateRGBSurfaceWithFormatFrom(
        const_cast<std::uint8_t*>(image.rgba.data()), image.width, image.height, 32, image.width * 4,
        SDL_PIXELFORMAT_ABGR8888);  // byte order R, G, B, A on little-endian
    if (!surface) throw std::runtime_error(std::string("SDL_CreateRGBSurface: ") + SDL_GetError());
    SDL_Texture* texture = SDL_CreateTextureFromSurface(renderer, surface);
    SDL_FreeSurface(surface);
    if (!texture) throw std::runtime_error(std::string("SDL_CreateTextureFromSurface: ") + SDL_GetError());
    SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_BLEND);
    // Pixel fonts must be sampled nearest-neighbour or every edge goes soft.
    SDL_SetTextureScaleMode(texture, SDL_ScaleModeNearest);
    return texture;
}

Image loadBmpPage(const std::filesystem::path& path) {
    SDL_Surface* loaded = SDL_LoadBMP(path.string().c_str());
    if (!loaded) throw std::runtime_error("cannot load page " + path.string() + ": " + SDL_GetError());
    const bool hasAlpha = loaded->format->Amask != 0;
    SDL_Surface* rgba = SDL_ConvertSurfaceFormat(loaded, SDL_PIXELFORMAT_ABGR8888, 0);
    SDL_FreeSurface(loaded);
    if (!rgba) throw std::runtime_error(std::string("SDL_ConvertSurfaceFormat: ") + SDL_GetError());

    Image image(rgba->w, rgba->h);
    SDL_LockSurface(rgba);
    for (int y = 0; y < rgba->h; ++y) {
        const auto* row = static_cast<const std::uint8_t*>(rgba->pixels) + static_cast<std::ptrdiff_t>(y) * rgba->pitch;
        for (int x = 0; x < rgba->w; ++x) {
            const std::uint8_t* src = row + x * 4;
            std::uint8_t* dst = image.pixel(x, y);
            // Opaque exports (white glyphs on black) become white + coverage alpha.
            dst[0] = hasAlpha ? src[0] : 255;
            dst[1] = hasAlpha ? src[1] : 255;
            dst[2] = hasAlpha ? src[2] : 255;
            dst[3] = hasAlpha ? src[3] : src[0];
        }
    }
    SDL_UnlockSurface(rgba);
    SDL_FreeSurface(rgba);
    return image;
}

} // namespace

SdlTextRenderer::SdlTextRenderer(SDL_Renderer* renderer, const Font& font, std::span<const Image> pages)
    : renderer_(renderer), invW_(1.0f / static_cast<float>(font.scaleW)), invH_(1.0f / static_cast<float>(font.scaleH)) {
    if (pages.size() != font.pages.size()) throw std::invalid_argument("one image per font page is required");
    try {
        for (const Image& page : pages) pages_.push_back(uploadPage(renderer, page));
    } catch (...) {
        for (SDL_Texture* t : pages_) SDL_DestroyTexture(t);
        throw;
    }
    vertices_.resize(pages_.size());
    indices_.resize(pages_.size());
}

SdlTextRenderer::SdlTextRenderer(SDL_Renderer* renderer, const Font& font, const std::filesystem::path& fontDir)
    : renderer_(renderer), invW_(1.0f / static_cast<float>(font.scaleW)), invH_(1.0f / static_cast<float>(font.scaleH)) {
    try {
        for (const std::string& file : font.pages) pages_.push_back(uploadPage(renderer, loadBmpPage(fontDir / file)));
    } catch (...) {
        for (SDL_Texture* t : pages_) SDL_DestroyTexture(t);
        throw;
    }
    vertices_.resize(pages_.size());
    indices_.resize(pages_.size());
}

SdlTextRenderer::~SdlTextRenderer() {
    for (SDL_Texture* t : pages_) SDL_DestroyTexture(t);
}

void SdlTextRenderer::appendQuad(int page, const PlacedGlyph& g, float x, float y, SDL_Color color) {
    auto& verts = vertices_[static_cast<std::size_t>(page)];
    auto& idx = indices_[static_cast<std::size_t>(page)];
    const int base = static_cast<int>(verts.size());

    const float u0 = static_cast<float>(g.srcX) * invW_;
    const float v0 = static_cast<float>(g.srcY) * invH_;
    const float u1 = static_cast<float>(g.srcX + g.srcW) * invW_;
    const float v1 = static_cast<float>(g.srcY + g.srcH) * invH_;
    verts.push_back({{x, y}, color, {u0, v0}});
    verts.push_back({{x + g.w, y}, color, {u1, v0}});
    verts.push_back({{x + g.w, y + g.h}, color, {u1, v1}});
    verts.push_back({{x, y + g.h}, color, {u0, v1}});
    for (int k : {0, 1, 2, 0, 2, 3}) idx.push_back(base + k);
}

void SdlTextRenderer::flush(int& drawCalls) {
    for (std::size_t p = 0; p < pages_.size(); ++p) {
        if (indices_[p].empty()) continue;
        SDL_RenderGeometry(renderer_, pages_[p], vertices_[p].data(), static_cast<int>(vertices_[p].size()),
                           indices_[p].data(), static_cast<int>(indices_[p].size()));
        ++drawCalls;
        vertices_[p].clear();
        indices_[p].clear();
    }
}

int SdlTextRenderer::draw(std::span<const PlacedGlyph> glyphs, const DrawOptions& options) {
    int drawCalls = 0;
    // Two passes (shadow, then text) so every shadow sits under every glyph;
    // interleaving them per glyph would let a shadow cover its left neighbour.
    for (int pass = options.shadow ? 0 : 1; pass < 2; ++pass) {
        for (const PlacedGlyph& g : glyphs) {
            if (g.page < 0 || static_cast<std::size_t>(g.page) >= pages_.size()) continue;
            const float alpha = options.typewriter ? options.typewriter->alpha(g.charIndex) : 1.0f;
            if (alpha <= 0.0f) continue;

            // Snap to whole pixels so effects never blur a pixel font.
            float x = std::round(options.originX + g.x);
            float y = std::round(options.originY + g.y);
            SDL_Color color{g.color.r, g.color.g, g.color.b, static_cast<Uint8>(std::lround(g.color.a * alpha))};
            if (pass == 0) {
                x += options.shadowOffset;
                y += options.shadowOffset;
                color = {0, 0, 0, static_cast<Uint8>(color.a * 3 / 5)};
            }
            appendQuad(g.page, g, x, y, color);
        }
        flush(drawCalls);
    }
    return drawCalls;
}

} // namespace bmf
