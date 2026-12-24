#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

#include "core/BmFont.hpp"
#include "core/RichText.hpp"

namespace bmf {

enum class Align { Left, Center, Right };

struct LayoutOptions {
    float maxWidth = 0.0f;        // wrap width in pixels; <= 0 disables wrapping
    Align align = Align::Left;
    bool kerning = true;
    float lineSpacing = 1.0f;     // multiplier on each line's height
    char32_t fallback = U'?';     // drawn for code points the font lacks
    int tabWidthInSpaces = 4;
};

// A glyph quad ready to draw: destination rectangle in layout space (origin at
// the top-left of the text block), source rectangle in atlas page `page`.
struct PlacedGlyph {
    float x = 0, y = 0, w = 0, h = 0;
    int srcX = 0, srcY = 0, srcW = 0, srcH = 0;
    int page = 0;
    Color color{};
    std::uint8_t effects = kEffectNone;
    std::size_t charIndex = 0;  // index into the input chars (typewriter, effects)
    std::size_t line = 0;
};

struct LineInfo {
    float top = 0;       // y of the line box
    float height = 0;    // tallest lineHeight * scale on the line
    float baseline = 0;  // y of the shared baseline
    float x = 0;         // alignment offset applied to the line
    float width = 0;     // pen extent, trailing spaces excluded
    std::size_t firstGlyph = 0;
    std::size_t glyphCount = 0;
    bool endsWithHardBreak = false;
};

struct TextLayout {
    std::vector<PlacedGlyph> glyphs;
    std::vector<LineInfo> lines;
    float width = 0;   // widest line
    float height = 0;  // total height of all lines
    std::size_t missingGlyphs = 0;
};

// Greedy line breaking with kerning and mixed scales:
//  - break opportunities are runs of spaces/tabs; '\n' forces a break
//  - spaces at a soft wrap are dropped, so wrapped lines are flush to the margin
//  - a word wider than the line is split between characters
//  - each line is as tall as its largest glyph scale, and every glyph on it
//    sits on one shared baseline
TextLayout layoutText(const Font& font, std::span<const StyledChar> chars, const LayoutOptions& options = {});

} // namespace bmf
