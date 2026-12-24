#pragma once

#include "core/BmFont.hpp"

// A tiny synthetic font with round numbers, so layout expectations can be
// worked out by hand: every printable ASCII glyph advances 10 px, is 8x10 px,
// lines are 12 px apart with the baseline 9 px below the line top. Space
// advances 5 px. "AV" kerns by -2.
inline bmf::Font makeTestFont() {
    bmf::Font font;
    font.face = "Test";
    font.size = 12;
    font.lineHeight = 12;
    font.base = 9;
    font.scaleW = 1024;
    font.scaleH = 16;
    font.pages = {"test_0.png"};
    int x = 0;
    for (char32_t c = U'!'; c <= U'~'; ++c) {
        font.glyphs.emplace(c, bmf::Glyph{c, x, 0, 8, 10, 1, 0, 10, 0});
        x += 9;
    }
    font.glyphs.emplace(U' ', bmf::Glyph{U' ', 0, 0, 0, 0, 0, 0, 5, 0});
    font.addKerning(U'A', U'V', -2);
    return font;
}
