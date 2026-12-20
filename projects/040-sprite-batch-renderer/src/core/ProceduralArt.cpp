#include "core/ProceduralArt.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>
#include <stdexcept>

namespace sb {

namespace {

float length(float x, float y) { return std::sqrt(x * x + y * y); }

// Signed distance to a closed polygon: negative inside. Distance is the
// nearest edge; the sign comes from a crossing-number test on the same loop.
float polygonDistance(std::span<const Vec2> v, Vec2 p) {
    float best = (p.x - v[0].x) * (p.x - v[0].x) + (p.y - v[0].y) * (p.y - v[0].y);
    float sign = 1.0f;
    for (std::size_t i = 0, j = v.size() - 1; i < v.size(); j = i, ++i) {
        const Vec2 e = v[j] - v[i];
        const Vec2 w = p - v[i];
        const float t = std::clamp((w.x * e.x + w.y * e.y) / (e.x * e.x + e.y * e.y), 0.0f, 1.0f);
        const Vec2 b = w - e * t;
        best = std::min(best, b.x * b.x + b.y * b.y);
        const bool c0 = p.y >= v[i].y;
        const bool c1 = p.y < v[j].y;
        const bool c2 = e.x * w.y > e.y * w.x;
        if ((c0 && c1 && c2) || (!c0 && !c1 && !c2)) {
            sign = -sign;
        }
    }
    return sign * std::sqrt(best);
}

std::array<Vec2, 10> starPoints(float outer, float inner) {
    std::array<Vec2, 10> pts{};
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const float r = (i % 2 == 0) ? outer : inner;
        const float a = -std::numbers::pi_v<float> / 2.0f +
                        static_cast<float>(i) * std::numbers::pi_v<float> / 5.0f;
        pts[i] = {r * std::cos(a), r * std::sin(a)};
    }
    return pts;
}

// Signed distance (in pixels) from p, relative to the image center, to the
// shape of radius r. Glow has no hard edge and is handled separately.
float shapeDistance(Shape shape, Vec2 p, float r) {
    switch (shape) {
        case Shape::Square: {
            const float corner = r * 0.18f;
            const float qx = std::abs(p.x) - (r - corner);
            const float qy = std::abs(p.y) - (r - corner);
            return length(std::max(qx, 0.0f), std::max(qy, 0.0f)) +
                   std::min(std::max(qx, qy), 0.0f) - corner;
        }
        case Shape::Circle:
            return length(p.x, p.y) - r;
        case Shape::Ring:
            return std::abs(length(p.x, p.y) - r * 0.72f) - r * 0.24f;
        case Shape::Diamond: {
            const std::array<Vec2, 4> pts{{{0.0f, -r}, {r, 0.0f}, {0.0f, r}, {-r, 0.0f}}};
            return polygonDistance(pts, p);
        }
        case Shape::Star: {
            const auto pts = starPoints(r, r * 0.45f);
            return polygonDistance(pts, p);
        }
        case Shape::Glow:
            return length(p.x, p.y) - r;
    }
    return 0.0f;
}

std::uint8_t toByte(float v) {
    return static_cast<std::uint8_t>(std::lround(std::clamp(v, 0.0f, 1.0f) * 255.0f));
}

} // namespace

Color Image::pixel(int x, int y) const {
    if (x < 0 || y < 0 || x >= width || y >= height) {
        throw std::out_of_range("Image::pixel: coordinate outside image");
    }
    const std::size_t i = static_cast<std::size_t>(y) * pitch() + static_cast<std::size_t>(x) * 4;
    return {rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]};
}

Image renderShape(Shape shape, int size) {
    if (size < kMinShapeSize || size > kMaxShapeSize) {
        throw std::invalid_argument("renderShape: size out of range");
    }
    Image img;
    img.width = size;
    img.height = size;
    img.rgba.assign(static_cast<std::size_t>(size) * static_cast<std::size_t>(size) * 4, 0);

    const float half = static_cast<float>(size) * 0.5f;
    const float radius = half - 1.0f;  // one pixel of margin for the antialiased edge
    for (int y = 0; y < size; ++y) {
        for (int x = 0; x < size; ++x) {
            const Vec2 p{static_cast<float>(x) + 0.5f - half, static_cast<float>(y) + 0.5f - half};
            const float dist = length(p.x, p.y) / radius;

            float alpha = 0.0f;
            if (shape == Shape::Glow) {
                // Quadratic falloff: bright core, soft edge, made for additive blending.
                const float t = std::max(0.0f, 1.0f - dist);
                alpha = t * t;
            } else {
                // Distance in pixels -> coverage of a one-pixel-wide filter.
                alpha = std::clamp(0.5f - shapeDistance(shape, p, radius), 0.0f, 1.0f);
            }
            // A gentle radial shade so flat tints still read as shapes.
            const float shade = 1.0f - 0.22f * std::clamp(dist, 0.0f, 1.0f);

            const std::size_t i = static_cast<std::size_t>(y) * img.pitch() + static_cast<std::size_t>(x) * 4;
            const std::uint8_t c = toByte(shape == Shape::Glow ? 1.0f : shade);
            img.rgba[i + 0] = c;
            img.rgba[i + 1] = c;
            img.rgba[i + 2] = c;
            img.rgba[i + 3] = toByte(alpha);
        }
    }
    return img;
}

AtlasLayout buildAtlas(std::span<const Shape> shapes, int cellSize, int padding) {
    if (shapes.empty()) {
        throw std::invalid_argument("buildAtlas: no shapes");
    }
    if (padding < 0 || padding > cellSize) {
        throw std::invalid_argument("buildAtlas: padding must be in [0, cellSize]");
    }
    const int count = static_cast<int>(shapes.size());
    const int cols = static_cast<int>(std::ceil(std::sqrt(static_cast<double>(count))));
    const int rows = (count + cols - 1) / cols;
    const int stride = cellSize + 2 * padding;

    AtlasLayout atlas;
    atlas.image.width = cols * stride;
    atlas.image.height = rows * stride;
    atlas.image.rgba.assign(atlas.image.pitch() * static_cast<std::size_t>(atlas.image.height), 0);
    atlas.regions.reserve(shapes.size());

    const float invW = 1.0f / static_cast<float>(atlas.image.width);
    const float invH = 1.0f / static_cast<float>(atlas.image.height);
    for (int i = 0; i < count; ++i) {
        const Image cell = renderShape(shapes[static_cast<std::size_t>(i)], cellSize);  // validates cellSize
        const int ox = (i % cols) * stride + padding;
        const int oy = (i / cols) * stride + padding;
        for (int y = 0; y < cellSize; ++y) {
            const auto src = cell.rgba.begin() + static_cast<std::ptrdiff_t>(static_cast<std::size_t>(y) * cell.pitch());
            const std::size_t dst = static_cast<std::size_t>(oy + y) * atlas.image.pitch() + static_cast<std::size_t>(ox) * 4;
            std::copy(src, src + static_cast<std::ptrdiff_t>(cell.pitch()),
                      atlas.image.rgba.begin() + static_cast<std::ptrdiff_t>(dst));
        }
        atlas.regions.push_back({static_cast<float>(ox) * invW, static_cast<float>(oy) * invH,
                                 static_cast<float>(ox + cellSize) * invW,
                                 static_cast<float>(oy + cellSize) * invH});
    }
    return atlas;
}

} // namespace sb
