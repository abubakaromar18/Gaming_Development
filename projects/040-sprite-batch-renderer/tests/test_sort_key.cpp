#include "core/SortKey.hpp"

#include <catch2/catch_test_macros.hpp>

#include <cmath>
#include <limits>

using namespace sb;

TEST_CASE("layer outranks every other field in every mode") {
    for (std::size_t i = 0; i < kSortModeCount; ++i) {
        const auto mode = static_cast<SortMode>(i);
        // Worst case for the higher layer: lowest blend, texture, nearest depth.
        const auto low = makeSortKey(mode, 0, 0.0f, BlendMode::Additive, 0xFFFE);
        const auto high = makeSortKey(mode, 1, 1.0f, BlendMode::Opaque, 0);
        CHECK(low < high);
    }
}

TEST_CASE("texture mode groups by blend first, then texture") {
    const auto opaqueTex9 = makeSortKey(SortMode::Texture, 2, 0.5f, BlendMode::Opaque, 9);
    const auto alphaTex1 = makeSortKey(SortMode::Texture, 2, 0.1f, BlendMode::Alpha, 1);
    const auto alphaTex3 = makeSortKey(SortMode::Texture, 2, 0.0f, BlendMode::Alpha, 3);
    CHECK(opaqueTex9 < alphaTex1);
    CHECK(alphaTex1 < alphaTex3);
    SECTION("depth is ignored") {
        CHECK(makeSortKey(SortMode::Texture, 0, 0.0f, BlendMode::Alpha, 4) ==
              makeSortKey(SortMode::Texture, 0, 0.9f, BlendMode::Alpha, 4));
    }
}

TEST_CASE("submission mode keys depend on the layer only") {
    CHECK(makeSortKey(SortMode::Submission, 3, 0.2f, BlendMode::Opaque, 7) ==
          makeSortKey(SortMode::Submission, 3, 0.8f, BlendMode::Additive, 1));
}

TEST_CASE("back-to-front puts larger depth first, front-to-back the reverse") {
    const auto far = makeSortKey(SortMode::BackToFront, 1, 0.9f, BlendMode::Alpha, 5);
    const auto near = makeSortKey(SortMode::BackToFront, 1, 0.1f, BlendMode::Alpha, 0);
    CHECK(far < near);

    const auto farF = makeSortKey(SortMode::FrontToBack, 1, 0.9f, BlendMode::Alpha, 0);
    const auto nearF = makeSortKey(SortMode::FrontToBack, 1, 0.1f, BlendMode::Alpha, 5);
    CHECK(nearF < farF);

    SECTION("equal depth falls back to texture so ties still batch") {
        CHECK(makeSortKey(SortMode::BackToFront, 1, 0.5f, BlendMode::Alpha, 2) <
              makeSortKey(SortMode::BackToFront, 1, 0.5f, BlendMode::Alpha, 3));
    }
}

TEST_CASE("depth quantization clamps, handles NaN and is monotonic") {
    CHECK(quantizeDepth(-1.0f) == 0);
    CHECK(quantizeDepth(0.0f) == 0);
    CHECK(quantizeDepth(1.0f) == kDepthMax);
    CHECK(quantizeDepth(42.0f) == kDepthMax);
    CHECK(quantizeDepth(std::numeric_limits<float>::quiet_NaN()) == 0);
    CHECK(quantizeDepth(std::numeric_limits<float>::infinity()) == kDepthMax);

    std::uint32_t previous = 0;
    for (int i = 0; i <= 1000; ++i) {
        const std::uint32_t q = quantizeDepth(static_cast<float>(i) / 1000.0f);
        CHECK(q >= previous);
        previous = q;
    }
}

TEST_CASE("an out-of-range depth cannot spill into the layer bits") {
    const auto key = makeSortKey(SortMode::FrontToBack, 0, 1e9f, BlendMode::Additive, 0xFFFE);
    CHECK((key >> kLayerShift) == 0);
}
