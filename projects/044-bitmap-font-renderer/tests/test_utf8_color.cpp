#include <catch2/catch_test_macros.hpp>

#include "core/Color.hpp"
#include "core/Utf8.hpp"

using namespace bmf;

TEST_CASE("UTF-8 decodes one to four byte sequences with their offsets") {
    const auto chars = decodeUtf8("a\xC3\xA9\xE2\x80\xA6\xF0\x9F\x8E\xAE");  // a é … 🎮
    REQUIRE(chars.size() == 4);
    CHECK(chars[0].codepoint == U'a');
    CHECK(chars[1].codepoint == U'\u00E9');
    CHECK(chars[2].codepoint == U'\u2026');
    CHECK(chars[3].codepoint == U'\U0001F3AE');
    CHECK(chars[0].offset == 0);
    CHECK(chars[1].offset == 1);
    CHECK(chars[2].offset == 3);
    CHECK(chars[3].offset == 6);
}

TEST_CASE("malformed UTF-8 becomes U+FFFD and decoding resumes") {
    SECTION("stray continuation byte") {
        const auto chars = decodeUtf8("a\x80" "b");
        REQUIRE(chars.size() == 3);
        CHECK(chars[1].codepoint == kReplacementChar);
        CHECK(chars[2].codepoint == U'b');
    }
    SECTION("truncated sequence at the end") {
        const auto chars = decodeUtf8("\xE2\x80");
        REQUIRE(chars.size() == 2);
        CHECK(chars[0].codepoint == kReplacementChar);
    }
    SECTION("overlong encoding of '/'") {
        const auto chars = decodeUtf8("\xC0\xAF");
        CHECK(chars.front().codepoint == kReplacementChar);
    }
    SECTION("UTF-16 surrogate") {
        const auto chars = decodeUtf8("\xED\xA0\x80");
        CHECK(chars.front().codepoint == kReplacementChar);
    }
}

TEST_CASE("appendUtf8 round-trips through decodeUtf8") {
    std::string s;
    for (char32_t cp : {U'A', U'\u00E9', U'\u2665', U'\U0001F600'}) appendUtf8(s, cp);
    const auto chars = decodeUtf8(s);
    REQUIRE(chars.size() == 4);
    CHECK(chars[2].codepoint == U'\u2665');
    CHECK(chars[3].codepoint == U'\U0001F600');
}

TEST_CASE("colors parse from hex and names") {
    CHECK(parseColor("#ff8000") == Color{255, 128, 0, 255});
    CHECK(parseColor("#f80") == Color{255, 136, 0, 255});
    CHECK(parseColor("#11223344") == Color{0x11, 0x22, 0x33, 0x44});
    CHECK(parseColor("gold").has_value());
    CHECK_FALSE(parseColor("#12").has_value());
    CHECK_FALSE(parseColor("#gg0000").has_value());
    CHECK_FALSE(parseColor("chartreuse").has_value());
}

TEST_CASE("hsvToRgb hits the primary colors") {
    CHECK(hsvToRgb(0.0f, 1.0f, 1.0f, 255) == Color{255, 0, 0, 255});
    CHECK(hsvToRgb(1.0f / 3.0f, 1.0f, 1.0f, 255) == Color{0, 255, 0, 255});
    CHECK(hsvToRgb(2.0f / 3.0f, 1.0f, 1.0f, 128) == Color{0, 0, 255, 128});
}
