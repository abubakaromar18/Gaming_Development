#pragma once

#include "core/Sprite.hpp"

#include <cstdint>
#include <string_view>

namespace sb {

// How sprites inside one layer are ordered before batching. Layers always
// come first, so these modes only trade order for draw calls *within* a layer.
enum class SortMode : std::uint8_t {
    Submission,   // keep the order sprites were submitted in (no reordering)
    Texture,      // group by blend mode then texture: fewest draw calls, order not kept
    BackToFront,  // farthest first, required for correct overlapping translucency
    FrontToBack,  // nearest first, lets a depth-tested GPU reject hidden opaque pixels
};
inline constexpr std::size_t kSortModeCount = 4;

constexpr std::string_view toString(SortMode mode) {
    switch (mode) {
        case SortMode::Submission: return "submission";
        case SortMode::Texture: return "texture";
        case SortMode::BackToFront: return "back-to-front";
        case SortMode::FrontToBack: return "front-to-back";
    }
    return "?";
}

// The sort key packs every ordering criterion into one 64-bit integer, most
// significant first, so a single integer comparison (or a radix sort) orders
// the whole frame:
//
//   63      56 55                    32 31     18 17  16 15            0
//  +----------+------------------------+---------+------+---------------+
//  |  layer   |   depth (24 bits)      | unused  |blend |   texture     |
//  +----------+------------------------+---------+------+---------------+
//
// Fields a mode doesn't use are left zero. Submission order is not stored:
// the sort is stable, so sprites with equal keys keep the order they arrived.
inline constexpr unsigned kLayerShift = 56;
inline constexpr unsigned kDepthShift = 32;
inline constexpr unsigned kBlendShift = 16;
inline constexpr std::uint32_t kDepthMax = (1u << 24) - 1;

// Maps depth in [0, 1] to a 24-bit integer. Out-of-range values clamp and
// NaN maps to 0, so a bad depth can't corrupt the neighbouring key fields.
std::uint32_t quantizeDepth(float depth);

std::uint64_t makeSortKey(SortMode mode, std::uint8_t layer, float depth, BlendMode blend,
                          TextureId texture);

} // namespace sb
