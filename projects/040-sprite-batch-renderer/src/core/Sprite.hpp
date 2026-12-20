#pragma once

#include "core/Math.hpp"

#include <cstddef>
#include <cstdint>
#include <string_view>

namespace sb {

// Opaque handle to a texture owned by the platform layer. The core never
// sees pixels on the GPU side; it only needs an id it can compare and sort.
using TextureId = std::uint16_t;
inline constexpr TextureId kInvalidTexture = 0xFFFF;

// Blend state is the second thing (after texture) that forces a new draw
// call: the GPU pipeline has to be reconfigured between modes.
enum class BlendMode : std::uint8_t { Opaque = 0, Alpha = 1, Additive = 2 };
inline constexpr std::size_t kBlendModeCount = 3;

constexpr std::string_view toString(BlendMode mode) {
    switch (mode) {
        case BlendMode::Opaque: return "opaque";
        case BlendMode::Alpha: return "alpha";
        case BlendMode::Additive: return "additive";
    }
    return "?";
}

// One textured quad as gameplay code describes it: in world space, with a
// pivot, rotation, tint and draw-order hints. The batcher turns it into four
// screen-space vertices.
struct Sprite {
    TextureId texture = kInvalidTexture;
    UvRect uv{};                // region of the texture (an atlas cell, say)
    Vec2 position{};            // world position of the pivot
    Vec2 size{1.0f, 1.0f};      // world-space width and height
    Vec2 origin{0.5f, 0.5f};    // pivot, normalized: (0,0) top-left, (1,1) bottom-right
    float rotation = 0.0f;      // radians, clockwise on screen (y-down)
    Color color{};              // multiplied with the texel color
    std::uint8_t layer = 0;     // coarse order: lower layers always draw first
    float depth = 0.0f;         // fine order inside a layer: 0 = nearest, 1 = farthest
    BlendMode blend = BlendMode::Alpha;
    bool flipX = false;
    bool flipY = false;
};

} // namespace sb
