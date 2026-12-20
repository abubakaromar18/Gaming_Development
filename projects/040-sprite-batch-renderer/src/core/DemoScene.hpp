#pragma once

#include "core/ArtLibrary.hpp"
#include "core/Math.hpp"
#include "core/ProceduralArt.hpp"
#include "core/Rng.hpp"
#include "core/SpriteBatcher.hpp"

#include <cstddef>
#include <cstdint>
#include <vector>

namespace sb {

// Layers used by the demo, from back to front.
inline constexpr std::uint8_t kTileLayer = 0;    // opaque floor tiles
inline constexpr std::uint8_t kMoverLayer = 1;   // alpha-blended shapes with depth
inline constexpr std::uint8_t kGlowLayer = 2;    // additive light blobs

struct DemoConfig {
    std::uint32_t spriteCount = 3000;      // movers; glows are a quarter of this
    Vec2 worldSize{3200.0f, 1800.0f};
    float tileSize = 128.0f;
    std::uint64_t seed = 1;

    static constexpr std::uint32_t kMaxSprites = 1'000'000;

    // Throws std::invalid_argument for a non-positive world or tile size or
    // too many sprites.
    void validate() const;
};

// A stress scene built to exercise every batching decision at once: three
// layers, three blend modes, five textures interleaved at random in the
// middle layer, per-sprite depth, rotation and tint. Pure simulation: update()
// advances it by an injected dt, emit() submits sprites to a batcher.
class DemoScene {
public:
    explicit DemoScene(DemoConfig config);

    // Throws std::invalid_argument for a negative or non-finite dt.
    void update(float dt);

    // Grows (spawning new sprites from the scene RNG) or shrinks the scene.
    // Throws std::invalid_argument above DemoConfig::kMaxSprites.
    void setSpriteCount(std::uint32_t count);

    std::uint32_t spriteCount() const { return static_cast<std::uint32_t>(movers_.size()); }
    std::size_t glowCount() const { return glows_.size(); }
    std::size_t tileCount() const { return tileColumns_ * tileRows_; }
    std::size_t totalSprites() const { return tileCount() + movers_.size() + glows_.size(); }

    Vec2 worldSize() const { return config_.worldSize; }
    float elapsed() const { return elapsed_; }

    void emit(SpriteBatcher& batcher, const ArtLibrary& art, TextureMode mode) const;

private:
    struct Mover {
        Vec2 position;
        Vec2 velocity;
        float angle;
        float spin;
        float size;
        float depth;
        Shape shape;
        Color color;
    };

    struct Glow {
        Vec2 position;
        Vec2 velocity;
        float phase;
        float size;
        Color color;
    };

    Mover spawnMover();
    Glow spawnGlow();
    void resizeGlows();

    DemoConfig config_;
    Rng rng_;
    std::size_t tileColumns_;
    std::size_t tileRows_;
    std::vector<Mover> movers_;
    std::vector<Glow> glows_;
    float elapsed_ = 0.0f;
};

} // namespace sb
