#pragma once

#include "core/Math.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <vector>

namespace sb {

// A CPU-side RGBA8 image, row-major, straight alpha. The platform layer
// uploads these as textures; the core only generates and lays them out.
struct Image {
    int width = 0;
    int height = 0;
    std::vector<std::uint8_t> rgba;

    std::size_t pitch() const { return static_cast<std::size_t>(width) * 4; }

    // Throws std::out_of_range outside the image.
    Color pixel(int x, int y) const;
};

// The demo's sprite shapes. Every texture is drawn from a signed distance
// function, so there are no asset files and any resolution is available.
enum class Shape : std::uint8_t { Square, Circle, Ring, Diamond, Star, Glow };
inline constexpr std::array<Shape, 6> kAllShapes{Shape::Square, Shape::Circle, Shape::Ring,
                                                 Shape::Diamond, Shape::Star, Shape::Glow};

constexpr std::string_view toString(Shape shape) {
    switch (shape) {
        case Shape::Square: return "square";
        case Shape::Circle: return "circle";
        case Shape::Ring: return "ring";
        case Shape::Diamond: return "diamond";
        case Shape::Star: return "star";
        case Shape::Glow: return "glow";
    }
    return "?";
}

inline constexpr int kMinShapeSize = 4;
inline constexpr int kMaxShapeSize = 1024;

// Renders a white, antialiased shape on transparent black. Coverage comes
// from the signed distance at each pixel center, so edges are smooth without
// supersampling. Color is applied later through the vertex tint.
// Throws std::invalid_argument if size is outside [kMinShapeSize, kMaxShapeSize].
Image renderShape(Shape shape, int size);

// One texture holding every shape on a grid, plus each shape's UV region.
// Transparent padding around each cell stops bilinear filtering from bleeding
// a neighbour's texels into a sprite's edge.
struct AtlasLayout {
    Image image;
    std::vector<UvRect> regions;  // regions[i] belongs to shapes[i]
};

// Throws std::invalid_argument for no shapes, a bad cell size or negative padding.
AtlasLayout buildAtlas(std::span<const Shape> shapes, int cellSize, int padding);

} // namespace sb
