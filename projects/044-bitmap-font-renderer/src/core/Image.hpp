#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace bmf {

// Tightly packed 8-bit RGBA pixels, row-major, top row first.
struct Image {
    int width = 0;
    int height = 0;
    std::vector<std::uint8_t> rgba;

    Image() = default;
    Image(int w, int h) : width(w), height(h), rgba(static_cast<std::size_t>(w) * static_cast<std::size_t>(h) * 4, 0) {}

    std::uint8_t* pixel(int x, int y) { return &rgba[(static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4]; }
    const std::uint8_t* pixel(int x, int y) const {
        return &rgba[(static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)) * 4];
    }
};

// Encodes a 32-bit BMP with a BITMAPV4HEADER, so the alpha channel survives
// (a plain BITMAPINFOHEADER would leave it undefined). SDL_LoadBMP reads it.
std::vector<std::uint8_t> encodeBmp(const Image& image);

} // namespace bmf
