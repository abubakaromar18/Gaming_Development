#include <catch2/catch_test_macros.hpp>
#include <catch2/matchers/catch_matchers_floating_point.hpp>

#include <cmath>

#include "core/RichText.hpp"
#include "core/TextEffects.hpp"
#include "core/TextLayout.hpp"
#include "TestFont.hpp"

using namespace bmf;
using Catch::Matchers::WithinAbs;

namespace {

TextLayout layoutMarkup(const char* markup) {
    static const Font font = makeTestFont();
    return layoutText(font, parseRichText(markup).chars);
}

} // namespace

TEST_CASE("wave moves only flagged glyphs, along a travelling sine") {
    const TextLayout l = layoutMarkup("A[wave]BC[/wave]");
    EffectParams p;
    p.waveAmplitude = 4.0f;
    p.waveFrequency = 1.0f;
    p.wavePhasePerChar = 0.5f;

    const auto out = applyEffects(l.glyphs, 0.25, p);  // quarter cycle
    CHECK(out[0].y == l.glyphs[0].y);
    CHECK(out[0].x == l.glyphs[0].x);
    // B is char 1: sin(2*pi*0.25 - 0.5) = cos(0.5).
    CHECK_THAT(out[1].y - l.glyphs[1].y, WithinAbs(4.0 * std::cos(0.5), 1e-4));
    CHECK_THAT(out[2].y - l.glyphs[2].y, WithinAbs(4.0 * std::cos(1.0), 1e-4));
    CHECK(out[1].x == l.glyphs[1].x);
}

TEST_CASE("shake is seeded, bounded and steps at its rate") {
    const TextLayout l = layoutMarkup("[shake]ABCDEFGH");
    EffectParams p;
    p.shakeAmplitude = 2.0f;
    p.shakeRate = 10.0f;

    const auto a = applyEffects(l.glyphs, 0.31, p);
    const auto b = applyEffects(l.glyphs, 0.31, p);
    const auto sameStep = applyEffects(l.glyphs, 0.39, p);
    const auto nextStep = applyEffects(l.glyphs, 0.41, p);
    p.seed = 99;
    const auto otherSeed = applyEffects(l.glyphs, 0.31, p);

    bool stepDiffers = false;
    bool seedDiffers = false;
    for (std::size_t i = 0; i < l.glyphs.size(); ++i) {
        CHECK(a[i].x == b[i].x);
        CHECK(a[i].y == b[i].y);
        CHECK(a[i].x == sameStep[i].x);
        CHECK(std::abs(a[i].x - l.glyphs[i].x) <= 2.0f);
        CHECK(std::abs(a[i].y - l.glyphs[i].y) <= 2.0f);
        stepDiffers = stepDiffers || nextStep[i].x != a[i].x;
        seedDiffers = seedDiffers || otherSeed[i].x != a[i].x;
    }
    CHECK(stepDiffers);
    CHECK(seedDiffers);
}

TEST_CASE("rainbow recolors glyphs but keeps their alpha") {
    const TextLayout l = layoutMarkup("[color=#ffffff80][rainbow]AB");
    const auto out = applyEffects(l.glyphs, 0.0, EffectParams{});
    CHECK(out[0].color.a == 0x80);
    CHECK_FALSE(out[0].color == out[1].color);  // hue spreads along the text
    CHECK_FALSE(out[0].color == l.glyphs[0].color);
}

TEST_CASE("the typewriter reveals visible characters at a fixed rate") {
    const RichText rich = parseRichText("ab c");
    Typewriter tw(rich.chars, 10.0f, 0.0f, 0.0f);
    CHECK(tw.visibleCount() == 0);
    tw.update(0.15);
    CHECK(tw.visibleCount() == 1);
    tw.update(0.06);
    CHECK(tw.visibleCount() == 3);  // 'b' and the free space after it
    CHECK_FALSE(tw.finished());
    tw.update(0.1);
    CHECK(tw.visibleCount() == 4);
    CHECK(tw.finished());
    CHECK_THAT(tw.duration(), WithinAbs(0.3, 1e-9));
}

TEST_CASE("pause tags hold the typewriter") {
    const RichText rich = parseRichText("a[pause=1]b[pause=0.5]");
    Typewriter tw(rich.chars, 10.0f, rich.trailingPause, 0.0f);
    CHECK_THAT(tw.duration(), WithinAbs(0.1 + 1.0 + 0.1 + 0.5, 1e-6));
    tw.update(1.0);
    CHECK(tw.visibleCount() == 1);
    tw.update(0.25);
    CHECK(tw.visibleCount() == 2);
    CHECK_FALSE(tw.finished());  // still in the trailing pause
}

TEST_CASE("each glyph fades in over the fade window") {
    const RichText rich = parseRichText("ab");
    Typewriter tw(rich.chars, 10.0f, 0.0f, 0.1f);
    tw.update(0.15);
    CHECK_THAT(tw.alpha(0), WithinAbs(0.5, 1e-6));
    CHECK(tw.alpha(1) == 0.0f);
    CHECK(tw.alpha(5) == 0.0f);
    tw.skip();
    CHECK(tw.finished());
    CHECK(tw.alpha(1) == 1.0f);
    tw.restart();
    CHECK(tw.visibleCount() == 0);
}

TEST_CASE("typewriter progress doesn't depend on frame rate") {
    const RichText rich = parseRichText("The quick brown fox jumps over the lazy dog.");
    Typewriter slow(rich.chars, 7.0f);
    Typewriter fast(rich.chars, 7.0f);
    // 2.5 s (not on a reveal boundary) at 30 fps and at 144 fps.
    for (int i = 0; i < 75; ++i) slow.update(1.0 / 30.0);
    for (int i = 0; i < 360; ++i) fast.update(1.0 / 144.0);
    CHECK(slow.visibleCount() == fast.visibleCount());
    CHECK(slow.visibleCount() > 10);
}

TEST_CASE("typewriter rejects nonsense input") {
    const RichText rich = parseRichText("x");
    CHECK_THROWS_AS(Typewriter(rich.chars, 0.0f), std::invalid_argument);
    Typewriter tw(rich.chars, 10.0f);
    CHECK_THROWS_AS(tw.update(-0.1), std::invalid_argument);
}
