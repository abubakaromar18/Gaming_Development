#include <catch2/catch_test_macros.hpp>

#include <set>

#include "core/BmFont.hpp"
#include "core/Image.hpp"
#include "core/PixelFont.hpp"

using namespace bmf;

namespace {

const PixelGlyphDef* defFor(char32_t cp) {
    for (const PixelGlyphDef& d : pixelFontGlyphs()) {
        if (d.codepoint == cp) return &d;
    }
    return nullptr;
}

// Ink pixels of a glyph in trimmed source-pixel coordinates (col, row on the 9-row grid).
std::vector<std::pair<int, int>> inkOf(const PixelGlyphDef& d) {
    int minCol = 99;
    for (const auto& row : d.rows) {
        for (std::size_t c = 0; c < row.size(); ++c) {
            if (row[c] == '#') minCol = std::min(minCol, static_cast<int>(c));
        }
    }
    std::vector<std::pair<int, int>> ink;
    for (std::size_t r = 0; r < d.rows.size(); ++r) {
        for (std::size_t c = 0; c < d.rows[r].size(); ++c) {
            if (d.rows[r][c] == '#') ink.emplace_back(static_cast<int>(c) - minCol, static_cast<int>(r));
        }
    }
    return ink;
}

} // namespace

TEST_CASE("the glyph table covers printable ASCII and is well formed") {
    std::set<char32_t> seen;
    for (const PixelGlyphDef& d : pixelFontGlyphs()) {
        CHECK(seen.insert(d.codepoint).second);
        REQUIRE_FALSE(d.rows.empty());
        CHECK(d.rows.size() <= static_cast<std::size_t>(kPixelGridRows));
        for (const auto& row : d.rows) CHECK(row.size() == d.rows.front().size());
    }
    for (char32_t c = U'!'; c <= U'~'; ++c) CHECK(seen.count(c) == 1);
}

TEST_CASE("generated glyphs are proportional and sit on the baseline") {
    PixelFontOptions options;
    options.scale = 3;
    const GeneratedFont gen = generatePixelFont(options);
    const Font& f = gen.font;

    CHECK(f.base == 21);
    CHECK(f.lineHeight == 30);
    CHECK(f.find(U'i')->xadvance < f.find(U'm')->xadvance);
    CHECK(f.find(U'i')->width == 3);
    CHECK(f.find(U' ')->xadvance == 9);

    const Glyph* capital = f.find(U'H');
    CHECK(capital->yoffset + capital->height == f.base);  // ends on the baseline
    const Glyph* g = f.find(U'g');
    CHECK(g->yoffset == 6);                               // x-height starts at row 2
    CHECK(g->yoffset + g->height == f.base + 2 * 3);      // two descender rows
}

TEST_CASE("the atlas is a power of two and glyphs never overlap") {
    const GeneratedFont gen = generatePixelFont();
    const Font& f = gen.font;
    CHECK((f.scaleH & (f.scaleH - 1)) == 0);
    CHECK(gen.atlas.width == f.scaleW);
    CHECK(gen.atlas.height == f.scaleH);

    std::vector<const Glyph*> inked;
    for (const auto& [id, g] : f.glyphs) {
        if (g.width > 0) inked.push_back(&g);
    }
    for (std::size_t i = 0; i < inked.size(); ++i) {
        for (std::size_t j = i + 1; j < inked.size(); ++j) {
            const Glyph& a = *inked[i];
            const Glyph& b = *inked[j];
            const bool apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y ||
                               b.y + b.height <= a.y;
            REQUIRE(apart);
        }
    }
}

TEST_CASE("atlas pixels reproduce the glyph bitmap, scaled") {
    PixelFontOptions options;
    options.scale = 2;
    const GeneratedFont gen = generatePixelFont(options);
    for (char32_t cp : {U'A', U'g', U'\u2665'}) {
        const Glyph& g = *gen.font.find(cp);
        const auto ink = inkOf(*defFor(cp));
        std::size_t opaque = 0;
        for (int y = g.y; y < g.y + g.height; ++y) {
            for (int x = g.x; x < g.x + g.width; ++x) opaque += gen.atlas.pixel(x, y)[3] == 255;
        }
        CHECK(opaque == ink.size() * 4);
        // RGB is white everywhere so filtering never darkens edges.
        CHECK(gen.atlas.pixel(0, 0)[0] == 255);
    }
}

TEST_CASE("auto-kerning tightens open pairs and never makes ink touch") {
    const PixelFontOptions options;  // scale 2, spacing 1, kern up to 1 column
    const GeneratedFont gen = generatePixelFont(options);
    const Font& f = gen.font;
    const int s = options.scale;

    CHECK(f.kerningFor(U'T', U'o') == -s);
    CHECK(f.kerningFor(U'L', U'T') == -s);
    CHECK(f.kerningFor(U'H', U'H') == 0);
    CHECK(f.kerningFor(U'\'', U'.') == 0);  // never face each other: left alone
    CHECK(f.kerning.size() > 100);

    // Independent brute-force check of every kerned pair.
    for (const auto& [key, amount] : f.kerning) {
        const auto first = static_cast<char32_t>(key >> 32);
        const auto second = static_cast<char32_t>(key & 0xFFFFFFFFu);
        const int offsetCols = (f.find(first)->xadvance + amount) / s;
        for (const auto& [ca, ra] : inkOf(*defFor(first))) {
            for (const auto& [cb, rb] : inkOf(*defFor(second))) {
                if (std::abs(ra - rb) > 1) continue;
                REQUIRE(offsetCols + cb - ca >= 2);  // at least one empty column between
            }
        }
    }
}

TEST_CASE("the generated font survives a trip through the .fnt text format") {
    const GeneratedFont gen = generatePixelFont();
    const Font parsed = parseBmFont(serializeBmFont(gen.font));
    CHECK(parsed.glyphs == gen.font.glyphs);
    CHECK(parsed.kerning == gen.font.kerning);
    CHECK(parsed.pages == gen.font.pages);
}

TEST_CASE("invalid generator options are rejected") {
    PixelFontOptions bad;
    bad.scale = 0;
    CHECK_THROWS_AS(generatePixelFont(bad), std::invalid_argument);
    PixelFontOptions narrow;
    narrow.atlasWidth = 4;
    CHECK_THROWS_AS(generatePixelFont(narrow), std::invalid_argument);
}

TEST_CASE("BMP encoding writes a top-down 32-bit image with alpha") {
    Image img(2, 1);
    const std::uint8_t px[8] = {10, 20, 30, 40, 50, 60, 70, 80};
    std::copy(std::begin(px), std::end(px), img.rgba.begin());
    const auto bmp = encodeBmp(img);
    REQUIRE(bmp.size() == 14 + 108 + 8);
    CHECK(bmp[0] == 'B');
    CHECK(bmp[1] == 'M');
    CHECK(bmp[14 + 108 + 0] == 30);  // B
    CHECK(bmp[14 + 108 + 2] == 10);  // R
    CHECK(bmp[14 + 108 + 3] == 40);  // A
    CHECK_THROWS_AS(encodeBmp(Image{}), std::invalid_argument);
}
