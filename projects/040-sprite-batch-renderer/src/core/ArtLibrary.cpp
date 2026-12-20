#include "core/ArtLibrary.hpp"

#include <stdexcept>
#include <utility>

namespace sb {

ArtLibrary::ArtLibrary(int cellSize, int atlasPadding) {
    images_.reserve(kAllShapes.size() + 1);
    for (const Shape shape : kAllShapes) {
        images_.push_back(renderShape(shape, cellSize));
    }
    AtlasLayout atlas = buildAtlas(kAllShapes, cellSize, atlasPadding);
    images_.push_back(std::move(atlas.image));
    atlasRegions_ = std::move(atlas.regions);
}

const Image& ArtLibrary::image(TextureId id) const {
    if (id >= images_.size()) {
        throw std::out_of_range("ArtLibrary: unknown texture id");
    }
    return images_[id];
}

SpriteSource ArtLibrary::source(Shape shape, TextureMode mode) const {
    const auto index = static_cast<std::size_t>(shape);
    if (mode == TextureMode::Atlas) {
        return {atlasTexture(), atlasRegions_[index]};
    }
    return {static_cast<TextureId>(index), UvRect{}};
}

} // namespace sb
