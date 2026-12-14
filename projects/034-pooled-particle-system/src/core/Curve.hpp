#pragma once

#include <array>
#include <cstddef>
#include <initializer_list>
#include <span>
#include <stdexcept>
#include <string>

#include "core/Math.hpp"

namespace fx {

// "Over-lifetime" curves: every particle has a normalized age t = age / life
// in [0, 1], and properties such as size and color are functions of t. That
// lets designers say "grow fast, then shrink and fade" once per effect
// instead of storing per-particle animation state.

template <class T>
struct Key {
    float t;
    T value;
};

// Piecewise-linear keyframe track with a fixed maximum number of keys, stored
// inline so curves never allocate and copy cheaply into effect definitions.
template <class T, std::size_t MaxKeys = 8>
class KeyframeTrack {
public:
    static constexpr std::size_t kMaxKeys = MaxKeys;

    // Keys must be non-empty, have t in [0, 1], and be strictly increasing.
    KeyframeTrack(std::initializer_list<Key<T>> keys) {
        if (keys.size() == 0) throw std::invalid_argument("curve needs at least one key");
        if (keys.size() > MaxKeys)
            throw std::invalid_argument("curve has more than " + std::to_string(MaxKeys) + " keys");
        float prev = -1.0f;
        for (const Key<T>& k : keys) {
            if (!(k.t >= 0.0f && k.t <= 1.0f))
                throw std::invalid_argument("curve key time must be within [0, 1]");
            if (!(k.t > prev)) throw std::invalid_argument("curve key times must be strictly increasing");
            prev = k.t;
            keys_[count_++] = k;
        }
    }

    static KeyframeTrack constant(T value) { return KeyframeTrack{{0.0f, value}}; }

    // Clamped evaluation: before the first key returns the first value, after
    // the last key returns the last value.
    T evaluate(float t) const {
        if (t <= keys_[0].t) return keys_[0].value;
        for (std::size_t i = 1; i < count_; ++i) {
            const Key<T>& b = keys_[i];
            if (t <= b.t) {
                const Key<T>& a = keys_[i - 1];
                return lerp(a.value, b.value, (t - a.t) / (b.t - a.t));
            }
        }
        return keys_[count_ - 1].value;
    }

    std::span<const Key<T>> keys() const { return {keys_.data(), count_}; }

private:
    std::array<Key<T>, MaxKeys> keys_{};
    std::size_t count_ = 0;
};

using Curve = KeyframeTrack<float>;
using Gradient = KeyframeTrack<Color4>;

// A track pre-sampled into a fixed lookup table. Evaluating a keyframe track
// means a segment search per particle per frame; the baked version is one
// multiply, one index, and one lerp with no branches on key count. This is
// what engines do at effect-load time ("curve baking"). The cost is a small,
// bounded approximation error at sharp corners between samples.
template <class T, std::size_t N = 64>
class BakedTrack {
    static_assert(N >= 2, "a baked track needs at least two samples");

public:
    static constexpr std::size_t kSamples = N;

    template <std::size_t K>
    explicit BakedTrack(const KeyframeTrack<T, K>& track) {
        for (std::size_t i = 0; i < N; ++i)
            samples_[i] = track.evaluate(static_cast<float>(i) / static_cast<float>(N - 1));
    }

    T sample(float t) const {
        if (!(t > 0.0f)) return samples_[0];
        if (t >= 1.0f) return samples_[N - 1];
        const float f = t * static_cast<float>(N - 1);
        const auto i = static_cast<std::size_t>(f);
        return lerp(samples_[i], samples_[i + 1], f - static_cast<float>(i));
    }

private:
    std::array<T, N> samples_{};
};

} // namespace fx
