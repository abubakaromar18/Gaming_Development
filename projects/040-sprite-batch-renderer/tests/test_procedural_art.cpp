#include "core/ArtLibrary.hpp"
#include "core/ProceduralArt.hpp"

#include <catch2/catch_approx.hpp>
#include <catch2/catch_test_macros.hpp>

#include <set>

using namespace sb;

TEST_CASE("rendered shapes have the requested size and transparent corners") {
    for (const Shape shape : kAllShapes) {
        const Image img = renderShape(shape, 32);
        CHECK(img.width == 32);
        CHECK(img.height == 32);
        CHECK(img.rgba.size() == 32u * 32u * 4u);
        CHECK(img.pixel(0, 0).a == 0);
        CHECK(img.pixel(31, 31).a == 0);
    }
}

TEST_CASE("shape silhouettes come from their distance functions") {
    const int n = 64;
    SECTION("filled shapes are opaque at the center") {
        for (const Shape s : {Shape::Square, Shape::Circle, Shape::Diamond, Shape::Star}) {
            CHECK(renderShape(s, n).pixel(n / 2, n / 2).a == 255);
        }
    }
    SECTION("a ring is hollow") {
        const Image ring = renderShape(Shape::Ring, n);
        CHECK(ring.pixel(n / 2, n / 2).a == 0);
        CHECK(ring.pixel(n / 2, n / 2 - 21).a == 255);  // on the band (radius ~0.72 * 31)
    }
    SECTION("a diamond is empty where a square is full") {
        CHECK(renderShape(Shape::Diamond, n).pixel(8, 8).a == 0);
        CHECK(renderShape(Shape::Square, n).pixel(8, 8).a == 255);
    }
    SECTION("a star has a tip on top and a notch between tips") {
        const Image star = renderShape(Shape::Star, n);
        CHECK(star.pixel(n / 2, 4).a == 255);       // top tip
        CHECK(star.pixel(n / 2, n - 8).a == 0);     // between the two bottom tips
    }
    SECTION("glow fades from a bright core to nothing") {
        const Image glow = renderShape(Shape::Glow, n);
        const auto center = glow.pixel(n / 2, n / 2).a;
        const auto mid = glow.pixel(n / 2 + 15, n / 2).a;
        CHECK(center > 240);
        CHECK(mid < center);
        CHECK(mid > 0);
        CHECK(glow.pixel(n / 2 + 31, n / 2).a == 0);
    }
    SECTION("edges are antialiased, not binary") {
        const Image circle = renderShape(Shape::Circle, n);
        std::set<int> alphas;
        for (int x = 0; x < n; ++x) {
            alphas.insert(circle.pixel(x, n / 2 - 9).a);
        }
        CHECK(alphas.size() > 2);
    }
}

TEST_CASE("bad image arguments throw") {
    CHECK_THROWS_AS(renderShape(Shape::Circle, kMinShapeSize - 1), std::invalid_argument);
    CHECK_THROWS_AS(renderShape(Shape::Circle, kMaxShapeSize + 1), std::invalid_argument);
    const Image img = renderShape(Shape::Circle, 8);
    CHECK_THROWS_AS(img.pixel(8, 0), std::out_of_range);
    CHECK_THROWS_AS(img.pixel(0, -1), std::out_of_range);
    CHECK_THROWS_AS(buildAtlas({}, 16, 1), std::invalid_argument);
    CHECK_THROWS_AS(buildAtlas(kAllShapes, 16, -1), std::invalid_argument);
}

TEST_CASE("atlas packs every shape into its own padded cell") {
    const int cell = 32;
    const int pad = 2;
    const AtlasLayout atlas = buildAtlas(kAllShapes, cell, pad);
    REQUIRE(atlas.regions.size() == kAllShapes.size());
    // Six shapes: a 3x2 grid of 36-pixel cells.
    CHECK(atlas.image.width == 3 * (cell + 2 * pad));
    CHECK(atlas.image.height == 2 * (cell + 2 * pad));

    for (std::size_t i = 0; i < atlas.regions.size(); ++i) {
        const UvRect& r = atlas.regions[i];
        CHECK(r.u0 >= 0.0f);
        CHECK(r.v0 >= 0.0f);
        CHECK(r.u1 <= 1.0f);
        CHECK(r.v1 <= 1.0f);
        CHECK((r.u1 - r.u0) * static_cast<float>(atlas.image.width) == Catch::Approx(cell));
        for (std::size_t j = i + 1; j < atlas.regions.size(); ++j) {
            const UvRect& o = atlas.regions[j];
            const bool disjoint = r.u1 <= o.u0 || o.u1 <= r.u0 || r.v1 <= o.v0 || o.v1 <= r.v0;
            CHECK(disjoint);
        }

        // Pixels inside the region are exactly the standalone render.
        const Image standalone = renderShape(kAllShapes[i], cell);
        const int ox = static_cast<int>(r.u0 * static_cast<float>(atlas.image.width) + 0.5f);
        const int oy = static_cast<int>(r.v0 * static_cast<float>(atlas.image.height) + 0.5f);
        CHECK(atlas.image.pixel(ox + cell / 2, oy + cell / 2) == standalone.pixel(cell / 2, cell / 2));
        CHECK(atlas.image.pixel(ox + 5, oy + 9) == standalone.pixel(5, 9));
        // The padding gutter stays transparent.
        CHECK(atlas.image.pixel(ox - 1, oy + cell / 2).a == 0);
    }
}

TEST_CASE("art library maps shapes to textures per mode") {
    const ArtLibrary art(16);
    CHECK(art.images().size() == kAllShapes.size() + 1);
    std::set<TextureId> separate;
    for (const Shape s : kAllShapes) {
        const SpriteSource src = art.source(s, TextureMode::Separate);
        separate.insert(src.texture);
        CHECK(src.uv == UvRect{});
        const SpriteSource atl = art.source(s, TextureMode::Atlas);
        CHECK(atl.texture == art.atlasTexture());
        CHECK_FALSE(atl.uv == UvRect{});
    }
    CHECK(separate.size() == kAllShapes.size());
    CHECK(art.image(art.atlasTexture()).width > 16);
    CHECK_THROWS_AS(art.image(static_cast<TextureId>(art.images().size())), std::out_of_range);
}
