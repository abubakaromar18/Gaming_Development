#pragma once

#include <span>
#include <string>
#include <string_view>
#include <vector>

#include "core/BmFont.hpp"
#include "core/Image.hpp"

namespace bmf {

// One hand-drawn glyph on a 9-row grid: rows 0-6 sit above the baseline (row 6
// touches it), rows 7-8 are descenders. '#' is ink. Rows of one glyph share a
// width, which may be anything from 1 to 7 columns.
struct PixelGlyphDef {
    char32_t codepoint;
    std::vector<std::string_view> rows;
};

inline constexpr int kPixelGridRows = 9;
inline constexpr int kPixelBaselineRow = 7;  // rows above the baseline

// The built-in proportional pixel font: printable ASCII plus a few non-ASCII
// glyphs (é, …, —, ♥) so UTF-8 handling is visible on screen.
std::span<const PixelGlyphDef> pixelFontGlyphs();

struct PixelFontOptions {
    int scale = 2;           // each source pixel becomes scale x scale atlas pixels
    int padding = 1;         // transparent atlas pixels around every glyph
    int atlasWidth = 256;
    int letterSpacing = 1;   // empty columns after each glyph (in source pixels)
    int spaceAdvance = 3;    // width of ' ' in source pixels
    int maxKernColumns = 1;  // strongest automatic kerning, in source pixels
    std::string face = "Pixel5x7";
    std::string pageFile = "pixel5x7_0.bmp";
};

struct GeneratedFont {
    Font font;
    Image atlas;
};

// Builds a BMFont-compatible font and its atlas from the glyph table:
//  - trims every glyph to its ink, so widths are proportional
//  - shelf-packs the glyphs into one page whose height is a power of two
//  - derives kerning pairs from the glyph shapes ("optical" auto-kerning): a
//    pair is pulled together while no ink comes closer than one pixel,
//    checking neighbouring rows too so diagonals never touch
GeneratedFont generatePixelFont(const PixelFontOptions& options = {});

} // namespace bmf
