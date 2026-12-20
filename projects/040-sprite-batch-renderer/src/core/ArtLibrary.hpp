#pragma once

#include "core/ProceduralArt.hpp"
#include "core/Sprite.hpp"

#include <cstddef>
#include <cstdint>
#include <string_view>
#include <vector>

namespace sb {

// The same art packaged two ways, so the demo can flip between them live and
// show what an atlas does to the draw-call count.
enum class TextureMode : std::uint8_t {
    Separate,  // one texture per shape: every shape change is a texture break
    Atlas,     // all shapes in one texture: shape changes are just new UVs
};

constexpr std::string_view toString(TextureMode mode) {
    return mode == TextureMode::Atlas ? "atlas" : "separate";
}

struct SpriteSource {
    TextureId texture = kInvalidTexture;
    UvRect uv{};
};

// Owns every generated image. Texture ids are positions in images():
// ids 0..N-1 are the per-shape textures (in kAllShapes order), id N is the
// atlas. The platform layer uploads images() in order to honour that mapping.
class ArtLibrary {
public:
    // Throws std::invalid_argument for a bad cell size or padding.
    explicit ArtLibrary(int cellSize, int atlasPadding = 2);

    const std::vector<Image>& images() const { return images_; }

    // Throws std::out_of_range for an unknown id.
    const Image& image(TextureId id) const;

    SpriteSource source(Shape shape, TextureMode mode) const;

    TextureId atlasTexture() const { return static_cast<TextureId>(kAllShapes.size()); }

private:
    std::vector<Image> images_;
    std::vector<UvRect> atlasRegions_;
};

} // namespace sb
