#include <catch2/catch_test_macros.hpp>

#include <cstdint>
#include <string>

#include "core/RichText.hpp"
#include "core/TextLayout.hpp"
#include "TestFont.hpp"

using namespace bmf;

namespace {

TextLayout layout(const std::string& text, LayoutOptions options = {}) {
    static const Font font = makeTestFont();
    const RichText rich = parseRichText(text);
    return layoutText(font, rich.chars, options);
}

LayoutOptions wrapAt(float width) {
    LayoutOptions o;
    o.maxWidth = width;
    return o;
}

// SplitMix64, local to the tests: seeds the randomized layout checks.
struct TestRng {
    std::uint64_t state;
    std::uint64_t next() {
        std::uint64_t z = (state += 0x9E3779B97F4A7C15ULL);
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
        return z ^ (z >> 31);
    }
};

} // namespace

TEST_CASE("glyphs advance along the pen with their x offset") {
    const TextLayout l = layout("AB");
    REQUIRE(l.glyphs.size() == 2);
    CHECK(l.glyphs[0].x == 1.0f);
    CHECK(l.glyphs[1].x == 11.0f);
    CHECK(l.glyphs[0].y == 0.0f);
    CHECK(l.glyphs[0].w == 8.0f);
    CHECK(l.width == 20.0f);
    CHECK(l.height == 12.0f);
    CHECK(l.lines.size() == 1);
}

TEST_CASE("kerning pulls pairs together and can be switched off") {
    const TextLayout kerned = layout("AV");
    CHECK(kerned.glyphs[1].x == 9.0f);
    CHECK(kerned.width == 18.0f);

    LayoutOptions off;
    off.kerning = false;
    CHECK(layout("AV", off).width == 20.0f);
    CHECK(layout("VA").width == 20.0f);  // kerning is ordered
}

TEST_CASE("word wrap breaks at spaces and drops them") {
    const TextLayout l = layout("AAA AAA", wrapAt(50));
    REQUIRE(l.lines.size() == 2);
    CHECK(l.lines[0].width == 30.0f);
    CHECK(l.lines[1].width == 30.0f);
    CHECK_FALSE(l.lines[0].endsWithHardBreak);
    REQUIRE(l.glyphs.size() == 6);
    CHECK(l.glyphs[3].x == 1.0f);  // flush left: the space was the break
    CHECK(l.glyphs[3].y == 12.0f);
    CHECK(l.glyphs[3].line == 1);
}

TEST_CASE("a line that fits exactly does not wrap") {
    CHECK(layout("AAA AAA", wrapAt(65)).lines.size() == 1);
    CHECK(layout("AAA AAA", wrapAt(64.9f)).lines.size() == 2);
}

TEST_CASE("trailing spaces don't count toward the wrap width") {
    const TextLayout l = layout("AAA     ", wrapAt(30));
    CHECK(l.lines.size() == 1);
    CHECK(l.lines[0].width == 30.0f);
}

TEST_CASE("words longer than the line are split between characters") {
    const TextLayout l = layout("AAAAAAA", wrapAt(30));
    REQUIRE(l.lines.size() == 3);
    CHECK(l.lines[0].glyphCount == 3);
    CHECK(l.lines[1].glyphCount == 3);
    CHECK(l.lines[2].glyphCount == 1);
}

TEST_CASE("newlines force breaks, and empty lines keep their height") {
    const TextLayout l = layout("A\n\nB");
    REQUIRE(l.lines.size() == 3);
    CHECK(l.lines[0].endsWithHardBreak);
    CHECK(l.lines[1].glyphCount == 0);
    CHECK(l.lines[1].height == 12.0f);
    CHECK(l.glyphs[1].y == 24.0f);
    CHECK(l.height == 36.0f);

    CHECK(layout("A\n").lines.size() == 2);
    CHECK(layout("").lines.size() == 1);
}

TEST_CASE("leading spaces indent a paragraph but not a soft-wrapped line") {
    CHECK(layout("  A").glyphs[0].x == 11.0f);
    const TextLayout l = layout("AA  AA", wrapAt(25));
    CHECK(l.glyphs[2].x == 1.0f);
}

TEST_CASE("alignment offsets each line within the wrap width") {
    LayoutOptions center = wrapAt(100);
    center.align = Align::Center;
    const TextLayout c = layout("AA", center);
    CHECK(c.lines[0].x == 40.0f);
    CHECK(c.glyphs[0].x == 41.0f);

    LayoutOptions right = wrapAt(100);
    right.align = Align::Right;
    CHECK(layout("AA", right).glyphs[0].x == 81.0f);

    // Without a wrap width, lines align against the widest line.
    LayoutOptions noWrap;
    noWrap.align = Align::Right;
    const TextLayout n = layout("AAAA\nA", noWrap);
    CHECK(n.lines[1].x == 30.0f);
}

TEST_CASE("mixed scales share one baseline and grow the line") {
    const TextLayout l = layout("a[scale=2]B[/scale]");
    REQUIRE(l.glyphs.size() == 2);
    CHECK(l.lines[0].height == 24.0f);
    CHECK(l.lines[0].baseline == 18.0f);
    CHECK(l.glyphs[0].y == 9.0f);   // small glyph pushed down to the shared baseline
    CHECK(l.glyphs[1].y == 0.0f);
    CHECK(l.glyphs[1].h == 20.0f);
    CHECK(l.glyphs[1].x == 10.0f + 2.0f);  // pen 10 + xoffset 1 * 2
    // Each glyph's own line top sits base * scale above the shared baseline.
    CHECK(l.glyphs[0].y + 9.0f == l.lines[0].baseline);
    CHECK(l.glyphs[1].y + 18.0f == l.lines[0].baseline);
}

TEST_CASE("line spacing scales the distance between lines") {
    LayoutOptions o;
    o.lineSpacing = 1.5f;
    const TextLayout l = layout("A\nB", o);
    CHECK(l.lines[1].top == 18.0f);
}

TEST_CASE("missing glyphs fall back to '?' and are counted") {
    const TextLayout l = layout("A\xE2\x99\xA5" "B");  // the test font has no heart
    CHECK(l.missingGlyphs == 1);
    REQUIRE(l.glyphs.size() == 3);
    CHECK(l.glyphs[1].srcX == makeTestFont().find(U'?')->x);
}

TEST_CASE("glyphs carry style and the index of their source character") {
    const TextLayout l = layout("A [color=#00ff00][wave]B");
    REQUIRE(l.glyphs.size() == 2);
    CHECK(l.glyphs[1].charIndex == 2);
    CHECK(l.glyphs[1].color == Color{0, 255, 0, 255});
    CHECK(l.glyphs[1].effects == kEffectWave);
}

TEST_CASE("randomized text always respects the wrap width") {
    const Font font = makeTestFont();
    TestRng rng{2026};
    for (int trial = 0; trial < 300; ++trial) {
        std::string text;
        const auto length = 1 + rng.next() % 120;
        for (std::uint64_t i = 0; i < length; ++i) {
            const auto roll = rng.next() % 10;
            text.push_back(roll < 2 ? ' ' : (roll == 2 && i % 7 == 0 ? '\n' : static_cast<char>('A' + rng.next() % 26)));
        }
        const float width = static_cast<float>(10 + rng.next() % 200);
        const auto chars = plainText(text);
        const TextLayout l = layoutText(font, chars, wrapAt(width));

        std::size_t letters = 0;
        for (char c : text) letters += (c != ' ' && c != '\n');
        REQUIRE(l.glyphs.size() == letters);

        for (const LineInfo& line : l.lines) {
            // Only a single glyph wider than the line may overflow it.
            if (line.glyphCount > 1) REQUIRE(line.width <= width + 1e-3f);
        }
        for (std::size_t i = 1; i < l.glyphs.size(); ++i) {
            REQUIRE(l.glyphs[i].charIndex > l.glyphs[i - 1].charIndex);
            REQUIRE(l.glyphs[i].line >= l.glyphs[i - 1].line);
        }
    }
}
