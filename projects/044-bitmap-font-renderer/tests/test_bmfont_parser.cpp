#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include "core/BmFont.hpp"
#include "TestFont.hpp"

using namespace bmf;
using Catch::Matchers::ContainsSubstring;

namespace {

// Shaped like the output of AngelCode's BMFont tool, CRLF line endings included.
constexpr const char* kSample =
    "info face=\"Comic Pixel\" size=-16 bold=0 italic=0 charset=\"\" unicode=1 stretchH=100 smooth=1 aa=1 "
    "padding=0,0,0,0 spacing=1,1 outline=0\r\n"
    "common lineHeight=18 base=14 scaleW=128 scaleH=64 pages=2 packed=0 alphaChnl=1 redChnl=0 greenChnl=0 "
    "blueChnl=0\r\n"
    "page id=0 file=\"comic_0.png\"\r\n"
    "page id=1 file=\"comic 1.png\"\r\n"
    "chars count=3\r\n"
    "char id=32   x=0     y=0     width=0     height=0     xoffset=0     yoffset=14    xadvance=4     page=0  chnl=15\r\n"
    "char id=65   x=10    y=0     width=9     height=12    xoffset=0     yoffset=2     xadvance=10    page=0  chnl=15\r\n"
    "char id=86   x=0     y=20    width=9     height=12    xoffset=-1    yoffset=2     xadvance=9     page=1  chnl=15\r\n"
    "kernings count=2\r\n"
    "kerning first=65  second=86  amount=-2\r\n"
    "kerning first=86  second=65  amount=-1\r\n";

std::string replace(std::string s, const std::string& from, const std::string& to) {
    const auto at = s.find(from);
    REQUIRE(at != std::string::npos);
    return s.replace(at, from.size(), to);
}

} // namespace

TEST_CASE("parses a BMFont text file") {
    const Font font = parseBmFont(kSample);
    CHECK(font.face == "Comic Pixel");
    CHECK(font.size == 16);
    CHECK(font.lineHeight == 18);
    CHECK(font.base == 14);
    CHECK(font.scaleW == 128);
    REQUIRE(font.pages.size() == 2);
    CHECK(font.pages[1] == "comic 1.png");  // quoted value with a space
    REQUIRE(font.glyphs.size() == 3);

    const Glyph* v = font.find(U'V');
    REQUIRE(v != nullptr);
    CHECK(v->xoffset == -1);
    CHECK(v->page == 1);
    CHECK(v->y == 20);
    CHECK(font.find(U'Z') == nullptr);

    CHECK(font.kerningFor(U'A', U'V') == -2);
    CHECK(font.kerningFor(U'V', U'A') == -1);
    CHECK(font.kerningFor(U'A', U'A') == 0);
}

TEST_CASE("unknown tags and keys are ignored for forward compatibility") {
    const std::string text = std::string(kSample) + "sdf distanceRange=4\n";
    CHECK_NOTHROW(parseBmFont(replace(text, "chnl=15\r\nkernings", "chnl=15 future=1\r\nkernings")));
}

TEST_CASE("structural errors throw with the offending line number") {
    auto expectError = [](const std::string& text, int line, const std::string& fragment) {
        try {
            parseBmFont(text);
            FAIL("expected BmFontParseError");
        } catch (const BmFontParseError& e) {
            CHECK(e.line() == line);
            CHECK_THAT(e.what(), ContainsSubstring(fragment));
        }
    };
    const std::string sample = kSample;

    SECTION("bad integer") { expectError(replace(sample, "x=10 ", "x=1O "), 7, "not an integer"); }
    SECTION("glyph outside its page") { expectError(replace(sample, "y=20 ", "y=60 "), 8, "outside its atlas"); }
    SECTION("page out of range") { expectError(replace(sample, "page=1  chnl", "page=2  chnl"), 8, "missing page"); }
    SECTION("missing required key") { expectError(replace(sample, "xadvance=10 ", ""), 7, "xadvance"); }
    SECTION("unterminated quote") { expectError(replace(sample, "\"comic_0.png\"", "\"comic_0.png"), 3, "unterminated"); }
    SECTION("char count mismatch") { expectError(replace(sample, "chars count=3", "chars count=4"), 5, "count=4"); }
    SECTION("kerning count mismatch") { expectError(replace(sample, "kernings count=2", "kernings count=3"), 9, "kerning"); }
    SECTION("duplicate char") {
        expectError(replace(sample, "char id=86 ", "char id=65 "), 8, "duplicate");
    }
    SECTION("char before common") {
        expectError("char id=65 x=0 y=0 width=1 height=1 xoffset=0 yoffset=0 xadvance=1 page=0\n", 1, "before 'common'");
    }
    SECTION("no common at all") {
        CHECK_THROWS_AS(parseBmFont("info face=\"x\"\n"), BmFontParseError);
    }
}

TEST_CASE("serialize then parse round-trips a font exactly") {
    const Font original = makeTestFont();
    const std::string text = serializeBmFont(original);
    const Font parsed = parseBmFont(text);

    CHECK(parsed.face == original.face);
    CHECK(parsed.lineHeight == original.lineHeight);
    CHECK(parsed.base == original.base);
    CHECK(parsed.pages == original.pages);
    CHECK(parsed.glyphs == original.glyphs);
    CHECK(parsed.kerning == original.kerning);
    // Deterministic output: serializing the parsed font gives identical bytes.
    CHECK(serializeBmFont(parsed) == text);
}
