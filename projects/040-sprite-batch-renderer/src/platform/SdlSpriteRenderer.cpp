#include "platform/SdlSpriteRenderer.hpp"

#include <cstddef>
#include <stdexcept>
#include <string>

namespace sb::platform {

namespace {

// SDL_RenderGeometryRaw reads colors as SDL_Color through a stride, so our
// Color only has to have the same four-byte layout; the rest of Vertex is
// addressed through strides and never reinterpreted.
static_assert(sizeof(Color) == sizeof(SDL_Color));
static_assert(offsetof(Color, r) == offsetof(SDL_Color, r) && offsetof(Color, a) == offsetof(SDL_Color, a));
static_assert(sizeof(std::uint32_t) == sizeof(int), "indices are handed to SDL as 4-byte ints");

[[noreturn]] void fail(const char* what) {
    throw std::runtime_error(std::string(what) + ": " + SDL_GetError());
}

SDL_BlendMode toSdl(BlendMode mode) {
    switch (mode) {
        case BlendMode::Opaque: return SDL_BLENDMODE_NONE;
        case BlendMode::Alpha: return SDL_BLENDMODE_BLEND;
        case BlendMode::Additive: return SDL_BLENDMODE_ADD;
    }
    return SDL_BLENDMODE_BLEND;
}

} // namespace

SdlSpriteRenderer::SdlSpriteRenderer(SDL_Renderer* renderer, std::span<const Image> images)
    : renderer_(renderer) {
    if (renderer_ == nullptr) {
        throw std::invalid_argument("SdlSpriteRenderer: null renderer");
    }
    textures_.reserve(images.size());
    for (const Image& img : images) {
        TexturePtr tex{SDL_CreateTexture(renderer_, SDL_PIXELFORMAT_RGBA32, SDL_TEXTUREACCESS_STATIC,
                                         img.width, img.height)};
        if (!tex) {
            fail("SDL_CreateTexture");
        }
        if (SDL_UpdateTexture(tex.get(), nullptr, img.rgba.data(), static_cast<int>(img.pitch())) != 0) {
            fail("SDL_UpdateTexture");
        }
        textures_.push_back(std::move(tex));
    }
}

std::size_t SdlSpriteRenderer::draw(const FrameGeometry& frame, std::span<const std::uint32_t> quadIndices) {
    constexpr int stride = static_cast<int>(sizeof(Vertex));
    const auto* indices = static_cast<const void*>(quadIndices.data());

    for (const Batch& batch : frame.batches) {
        if (batch.texture >= textures_.size()) {
            throw std::runtime_error("SdlSpriteRenderer: batch uses an unknown texture id");
        }
        if (batch.indexCount() > quadIndices.size()) {
            throw std::runtime_error("SdlSpriteRenderer: batch larger than the shared index buffer");
        }
        SDL_Texture* tex = textures_[batch.texture].get();
        // Blend state lives on the texture in SDL_Renderer; setting it is a
        // cheap CPU-side flag, the GPU state change happens at the draw.
        if (SDL_SetTextureBlendMode(tex, toSdl(batch.blend)) != 0) {
            fail("SDL_SetTextureBlendMode");
        }

        // Every batch starts at its own first vertex, so all of them can use
        // the same quad index pattern (0,1,2, 2,3,0, 4,5,6, ...).
        const Vertex* v = frame.vertices.data() + batch.firstVertex;
        const int rc = SDL_RenderGeometryRaw(renderer_, tex,
                                             &v->x, stride,
                                             reinterpret_cast<const SDL_Color*>(&v->color), stride,
                                             &v->u, stride,
                                             static_cast<int>(batch.vertexCount()),
                                             indices, static_cast<int>(batch.indexCount()), 4);
        if (rc != 0) {
            fail("SDL_RenderGeometryRaw");
        }
    }
    return frame.batches.size();
}

} // namespace sb::platform
