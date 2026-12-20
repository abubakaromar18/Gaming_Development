#include "core/SortKey.hpp"

namespace sb {

std::uint32_t quantizeDepth(float depth) {
    if (!(depth > 0.0f)) {
        return 0;  // negatives and NaN
    }
    if (depth >= 1.0f) {
        return kDepthMax;
    }
    // double keeps the product exact; float would round near the top of the range.
    return static_cast<std::uint32_t>(static_cast<double>(depth) * kDepthMax + 0.5);
}

std::uint64_t makeSortKey(SortMode mode, std::uint8_t layer, float depth, BlendMode blend,
                          TextureId texture) {
    const std::uint64_t layerBits = static_cast<std::uint64_t>(layer) << kLayerShift;
    const std::uint64_t stateBits = (static_cast<std::uint64_t>(blend) << kBlendShift) | texture;

    switch (mode) {
        case SortMode::Submission:
            return layerBits;
        case SortMode::Texture:
            return layerBits | stateBits;
        case SortMode::BackToFront: {
            // Farther sprites must come first, so invert the depth.
            const std::uint64_t d = kDepthMax - quantizeDepth(depth);
            return layerBits | (d << kDepthShift) | stateBits;
        }
        case SortMode::FrontToBack: {
            const std::uint64_t d = quantizeDepth(depth);
            return layerBits | (d << kDepthShift) | stateBits;
        }
    }
    return layerBits;
}

} // namespace sb
