#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_floating_point.hpp>
#include <catch2/matchers/catch_matchers_string.hpp>

#include <string>

#include "core/RichText.hpp"
#include "core/Utf8.hpp"

using namespace bmf;
using Catch::Matchers::ContainsSubstring;
using Catch::Matchers::WithinAbs;

namespace {

std::string textOf(const RichText& rich) {
    std::string out;
    for (const StyledChar& c : rich.chars) appendUtf8(out, c.codepoint);
    return out;
}

} // namespace

TEST_CASE("plain text passes through with the base style") {
    TextStyle base;
    base.color = {10, 20, 30, 255};
    const RichText rich = parseRichText("Hello, world", base);
    CHECK(textOf(rich) == "Hello, world");
    CHECK(rich.diagnostics.empty());
    CHECK(rich.chars.front().style == base);
}

TEST_CASE("color, scale and effect tags style the characters inside them") {
    const RichText rich = parseRichText("a[color=#ff0000]b[scale=2]c[wave]d[/wave][/scale]e[/color]f");
    REQUIRE(textOf(rich) == "abcdef");
    CHECK(rich.diagnostics.empty());

    const Color red{255, 0, 0, 255};
    CHECK(rich.chars[0].style.color == Color{});
    CHECK(rich.chars[1].style.color == red);
    CHECK(rich.chars[2].style.scale == 2.0f);
    CHECK(rich.chars[2].style.color == red);  // inherited from the outer tag
    CHECK(rich.chars[3].style.effects == kEffectWave);
    CHECK(rich.chars[4].style.scale == 1.0f);
    CHECK(rich.chars[4].style.effects == kEffectNone);
    CHECK(rich.chars[4].style.color == red);
    CHECK(rich.chars[5].style == TextStyle{});
}

TEST_CASE("effects combine as a bit set") {
    const RichText rich = parseRichText("[wave][shake][rainbow]x[/rainbow][/shake][/wave]");
    REQUIRE(rich.chars.size() == 1);
    CHECK(rich.chars[0].style.effects == (kEffectWave | kEffectShake | kEffectRainbow));
}

TEST_CASE("a doubled open bracket is literal and a lone close bracket needs no escape") {
    const RichText rich = parseRichText("[[x] and y]");
    CHECK(textOf(rich) == "[x] and y]");
    CHECK(rich.diagnostics.empty());
}

TEST_CASE("pause tags delay the next character and accumulate") {
    const RichText rich = parseRichText("Wait[pause=0.5][pause=0.25]... ok[pause=1]");
    REQUIRE(textOf(rich) == "Wait... ok");
    CHECK_THAT(rich.chars[4].pauseBefore, WithinAbs(0.75, 1e-6));
    CHECK(rich.chars[3].pauseBefore == 0.0f);
    CHECK_THAT(rich.trailingPause, WithinAbs(1.0, 1e-6));
}

TEST_CASE("closing an outer tag implicitly closes inner ones") {
    const RichText rich = parseRichText("[color=red]a[wave]b[/color]c");
    REQUIRE(textOf(rich) == "abc");
    CHECK(rich.chars[2].style == TextStyle{});
    REQUIRE(rich.diagnostics.size() == 1);
    CHECK_THAT(rich.diagnostics[0].message, ContainsSubstring("implicitly closed"));
}

TEST_CASE("bad markup is shown as text and reported, never thrown") {
    SECTION("unknown tag stays visible") {
        const RichText rich = parseRichText("a[blink]b");
        CHECK(textOf(rich) == "a[blink]b");
        REQUIRE(rich.diagnostics.size() == 1);
        CHECK(rich.diagnostics[0].offset == 1);
    }
    SECTION("unterminated tag") {
        const RichText rich = parseRichText("100 [coins");
        CHECK(textOf(rich) == "100 [coins");
        CHECK(rich.diagnostics.size() == 1);
    }
    SECTION("stray closing tag") {
        const RichText rich = parseRichText("x[/wave]y");
        CHECK(textOf(rich) == "xy");
        CHECK_THAT(rich.diagnostics.at(0).message, ContainsSubstring("no matching"));
    }
    SECTION("unclosed tag at the end") {
        const RichText rich = parseRichText("[shake]boo");
        CHECK(rich.chars.back().style.effects == kEffectShake);
        CHECK_THAT(rich.diagnostics.at(0).message, ContainsSubstring("unclosed"));
    }
    SECTION("bad arguments keep the style but still pair with their close tag") {
        const RichText rich = parseRichText("[color=nope]a[/color][scale=99]b[/scale][pause=x]c");
        CHECK(textOf(rich) == "abc");
        CHECK(rich.diagnostics.size() == 3);
        CHECK(rich.chars[1].style.scale == 1.0f);
    }
}

TEST_CASE("source offsets point into the original UTF-8 bytes") {
    const RichText rich = parseRichText("\xC3\xA9[wave]x");  // é then a tag
    REQUIRE(rich.chars.size() == 2);
    CHECK(rich.chars[0].sourceOffset == 0);
    CHECK(rich.chars[1].sourceOffset == 8);
}
