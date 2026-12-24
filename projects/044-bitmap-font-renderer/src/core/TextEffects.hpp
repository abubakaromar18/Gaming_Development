#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

#include "core/RichText.hpp"
#include "core/TextLayout.hpp"

namespace bmf {

struct EffectParams {
    float waveAmplitude = 3.0f;     // pixels
    float waveFrequency = 1.5f;     // cycles per second
    float wavePhasePerChar = 0.6f;  // radians between neighbouring glyphs
    float shakeAmplitude = 1.5f;    // pixels
    float shakeRate = 18.0f;        // new random offsets per second
    float rainbowSpeed = 0.4f;      // hue cycles per second
    float rainbowSpread = 0.07f;    // hue step between neighbouring glyphs
    std::uint64_t seed = 0x5EED;    // drives shake; same seed + same time = same frame
};

// Returns a copy of `glyphs` with the per-glyph effects applied at `time`
// seconds. It is a pure function of (glyphs, time, params): no internal state,
// so pausing, scrubbing or replaying a cutscene shows exactly the same frame.
std::vector<PlacedGlyph> applyEffects(std::span<const PlacedGlyph> glyphs, double time, const EffectParams& params);

// Reveals text one character at a time, like a dialogue box. Each visible
// character costs 1/charsPerSecond, plus any [pause] placed before it. Time only advances
// through update(dt), so the platform decides what a frame is.
class Typewriter {
public:
    Typewriter(std::span<const StyledChar> chars, float charsPerSecond, float trailingPause = 0.0f,
               float fadeSeconds = 0.06f);

    void update(double dt);
    void skip();  // jump to the end, the usual "press A to finish the line"
    void restart();

    std::size_t visibleCount() const;
    bool finished() const;

    // 0..1 opacity of character `index`, so each glyph fades in briefly
    // instead of popping.
    float alpha(std::size_t index) const;

    double elapsed() const { return elapsed_; }
    double duration() const { return duration_; }

private:
    std::vector<double> revealAt_;  // time at which each character starts appearing
    double duration_ = 0.0;
    double elapsed_ = 0.0;
    double fadeSeconds_;
};

} // namespace bmf
