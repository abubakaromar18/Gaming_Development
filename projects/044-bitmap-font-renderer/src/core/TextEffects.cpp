#include "core/TextEffects.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>
#include <stdexcept>

namespace bmf {

namespace {

// Stateless hash -> [0, 1). Shake needs "random but repeatable per glyph and
// per time step", which a stream RNG can't give without storing state for every
// glyph; hashing (seed, glyph, step, axis) gives it for free.
float hash01(std::uint64_t seed, std::uint64_t a, std::uint64_t b, std::uint64_t c) {
    std::uint64_t z = seed ^ (a * 0x9E3779B97F4A7C15ULL) ^ (b * 0xC2B2AE3D27D4EB4FULL) ^ (c * 0x165667B19E3779F9ULL);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    z ^= z >> 31;
    return static_cast<float>(z >> 40) * 0x1.0p-24f;
}

} // namespace

std::vector<PlacedGlyph> applyEffects(std::span<const PlacedGlyph> glyphs, double time, const EffectParams& params) {
    std::vector<PlacedGlyph> out(glyphs.begin(), glyphs.end());
    const auto step = static_cast<std::uint64_t>(std::max(0.0, std::floor(time * params.shakeRate)));
    constexpr double kTau = 2.0 * std::numbers::pi;

    for (PlacedGlyph& g : out) {
        const auto index = static_cast<double>(g.charIndex);
        if (g.effects & kEffectWave) {
            const double phase = kTau * params.waveFrequency * time - params.wavePhasePerChar * index;
            g.y += static_cast<float>(std::sin(phase)) * params.waveAmplitude;
        }
        if (g.effects & kEffectShake) {
            g.x += (hash01(params.seed, g.charIndex, step, 0) * 2.0f - 1.0f) * params.shakeAmplitude;
            g.y += (hash01(params.seed, g.charIndex, step, 1) * 2.0f - 1.0f) * params.shakeAmplitude;
        }
        if (g.effects & kEffectRainbow) {
            const double hue = params.rainbowSpeed * time + params.rainbowSpread * index;
            g.color = hsvToRgb(static_cast<float>(hue - std::floor(hue)), 0.65f, 1.0f, g.color.a);
        }
    }
    return out;
}

Typewriter::Typewriter(std::span<const StyledChar> chars, float charsPerSecond, float trailingPause,
                       float fadeSeconds)
    : fadeSeconds_(fadeSeconds) {
    if (!(charsPerSecond > 0.0f)) throw std::invalid_argument("charsPerSecond must be positive");
    if (fadeSeconds < 0.0f) throw std::invalid_argument("fadeSeconds must not be negative");
    const double perChar = 1.0 / charsPerSecond;
    double t = 0.0;
    revealAt_.reserve(chars.size());
    for (const StyledChar& c : chars) {
        t += c.pauseBefore;
        // Spaces and line breaks reveal instantly; only visible letters cost time,
        // which matches how players perceive typing speed.
        if (c.codepoint != U' ' && c.codepoint != U'\n' && c.codepoint != U'\t') t += perChar;
        revealAt_.push_back(t);
    }
    duration_ = t + trailingPause;
}

void Typewriter::update(double dt) {
    if (dt < 0.0) throw std::invalid_argument("dt must not be negative");
    elapsed_ = std::min(duration_ + fadeSeconds_, elapsed_ + dt);
}

void Typewriter::skip() { elapsed_ = duration_ + fadeSeconds_; }

void Typewriter::restart() { elapsed_ = 0.0; }

std::size_t Typewriter::visibleCount() const {
    // Characters whose reveal time has been reached, i.e. revealAt <= elapsed.
    return static_cast<std::size_t>(std::upper_bound(revealAt_.begin(), revealAt_.end(), elapsed_) - revealAt_.begin());
}

bool Typewriter::finished() const { return elapsed_ >= duration_; }

float Typewriter::alpha(std::size_t index) const {
    if (index >= revealAt_.size()) return 0.0f;
    const double since = elapsed_ - revealAt_[index];
    if (since < 0.0) return 0.0f;
    if (fadeSeconds_ <= 0.0 || since >= fadeSeconds_) return 1.0f;
    return static_cast<float>(since / fadeSeconds_);
}

} // namespace bmf
