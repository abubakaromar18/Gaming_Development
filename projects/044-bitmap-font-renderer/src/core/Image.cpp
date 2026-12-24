#include <stdexcept>

#include "core/Image.hpp"

namespace bmf {

namespace {

void put16(std::vector<std::uint8_t>& out, std::uint32_t v) {
    out.push_back(static_cast<std::uint8_t>(v & 0xFF));
    out.push_back(static_cast<std::uint8_t>((v >> 8) & 0xFF));
}

void put32(std::vector<std::uint8_t>& out, std::uint32_t v) {
    put16(out, v & 0xFFFF);
    put16(out, v >> 16);
}

} // namespace

std::vector<std::uint8_t> encodeBmp(const Image& image) {
    if (image.width <= 0 || image.height <= 0 ||
        image.rgba.size() != static_cast<std::size_t>(image.width) * static_cast<std::size_t>(image.height) * 4) {
        throw std::invalid_argument("encodeBmp: image size and pixel buffer disagree");
    }
    constexpr std::uint32_t kFileHeader = 14;
    constexpr std::uint32_t kInfoHeader = 108;  // BITMAPV4HEADER
    const auto pixelBytes = static_cast<std::uint32_t>(image.rgba.size());

    std::vector<std::uint8_t> out;
    out.reserve(kFileHeader + kInfoHeader + pixelBytes);

    out.push_back('B');
    out.push_back('M');
    put32(out, kFileHeader + kInfoHeader + pixelBytes);
    put32(out, 0);  // reserved
    put32(out, kFileHeader + kInfoHeader);

    put32(out, kInfoHeader);
    put32(out, static_cast<std::uint32_t>(image.width));
    put32(out, static_cast<std::uint32_t>(-image.height));  // negative height = top-down rows
    put16(out, 1);   // planes
    put16(out, 32);  // bits per pixel
    put32(out, 3);   // BI_BITFIELDS
    put32(out, pixelBytes);
    put32(out, 2835);  // 72 DPI, in pixels per metre
    put32(out, 2835);
    put32(out, 0);  // palette size
    put32(out, 0);  // important colors
    // Channel masks for little-endian BGRA bytes.
    put32(out, 0x00FF0000);
    put32(out, 0x0000FF00);
    put32(out, 0x000000FF);
    put32(out, 0xFF000000);
    put32(out, 0x73524742);  // 'sRGB' color space
    for (int i = 0; i < 12; ++i) put32(out, 0);  // endpoints + gamma, unused for sRGB

    for (std::size_t i = 0; i < image.rgba.size(); i += 4) {
        out.push_back(image.rgba[i + 2]);
        out.push_back(image.rgba[i + 1]);
        out.push_back(image.rgba[i + 0]);
        out.push_back(image.rgba[i + 3]);
    }
    return out;
}

} // namespace bmf
