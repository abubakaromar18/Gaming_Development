#include "core/DemoScene.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>
#include <stdexcept>

namespace sb {

namespace {

constexpr std::array<Shape, 5> kMoverShapes{Shape::Square, Shape::Circle, Shape::Ring,
                                            Shape::Diamond, Shape::Star};

constexpr std::array<Color, 6> kPalette{{{255, 107, 107, 255},
                                         {255, 209, 102, 255},
                                         {6, 214, 160, 255},
                                         {17, 138, 178, 255},
                                         {181, 132, 255, 255},
                                         {255, 159, 243, 255}}};

constexpr std::array<Color, 3> kGlowPalette{{{255, 170, 60, 255}, {90, 200, 255, 255}, {200, 120, 255, 255}}};

std::uint8_t scaleChannel(std::uint8_t c, float k) {
    return static_cast<std::uint8_t>(std::lround(static_cast<float>(c) * std::clamp(k, 0.0f, 1.0f)));
}

// Reflect a coordinate back into [0, extent] and flip the velocity, so sprites
// bounce off the world edges. Clamping afterwards covers huge dt values.
void bounce(float& pos, float& vel, float extent) {
    if (pos < 0.0f) {
        pos = -pos;
        vel = std::abs(vel);
    } else if (pos > extent) {
        pos = 2.0f * extent - pos;
        vel = -std::abs(vel);
    }
    pos = std::clamp(pos, 0.0f, extent);
}

} // namespace

void DemoConfig::validate() const {
    if (!(worldSize.x > 0.0f) || !(worldSize.y > 0.0f) || !std::isfinite(worldSize.x) ||
        !std::isfinite(worldSize.y)) {
        throw std::invalid_argument("DemoConfig: world size must be positive and finite");
    }
    if (!(tileSize > 0.0f) || !std::isfinite(tileSize)) {
        throw std::invalid_argument("DemoConfig: tile size must be positive and finite");
    }
    if (spriteCount > kMaxSprites) {
        throw std::invalid_argument("DemoConfig: too many sprites");
    }
}

DemoScene::DemoScene(DemoConfig config)
    : config_(config), rng_(config.seed), tileColumns_(0), tileRows_(0) {
    config_.validate();
    tileColumns_ = static_cast<std::size_t>(std::ceil(config_.worldSize.x / config_.tileSize));
    tileRows_ = static_cast<std::size_t>(std::ceil(config_.worldSize.y / config_.tileSize));
    setSpriteCount(config_.spriteCount);
}

DemoScene::Mover DemoScene::spawnMover() {
    Mover m{};
    m.position = {rng_.range(0.0f, config_.worldSize.x), rng_.range(0.0f, config_.worldSize.y)};
    const float heading = rng_.range(0.0f, 2.0f * std::numbers::pi_v<float>);
    const float speed = rng_.range(40.0f, 220.0f);
    m.velocity = {std::cos(heading) * speed, std::sin(heading) * speed};
    m.angle = rng_.range(0.0f, 2.0f * std::numbers::pi_v<float>);
    m.spin = rng_.range(-2.5f, 2.5f);
    m.depth = rng_.uniform();
    // Farther sprites are smaller and darker, so depth sorting is visible.
    m.size = 52.0f - 34.0f * m.depth;
    m.shape = kMoverShapes[rng_.below(static_cast<std::uint32_t>(kMoverShapes.size()))];
    const Color base = kPalette[rng_.below(static_cast<std::uint32_t>(kPalette.size()))];
    const float light = 1.0f - 0.55f * m.depth;
    m.color = {scaleChannel(base.r, light), scaleChannel(base.g, light), scaleChannel(base.b, light), 235};
    return m;
}

DemoScene::Glow DemoScene::spawnGlow() {
    Glow g{};
    g.position = {rng_.range(0.0f, config_.worldSize.x), rng_.range(0.0f, config_.worldSize.y)};
    g.velocity = {rng_.range(-60.0f, 60.0f), rng_.range(-60.0f, 60.0f)};
    g.phase = rng_.range(0.0f, 2.0f * std::numbers::pi_v<float>);
    g.size = rng_.range(70.0f, 150.0f);
    g.color = kGlowPalette[rng_.below(static_cast<std::uint32_t>(kGlowPalette.size()))];
    return g;
}

void DemoScene::resizeGlows() {
    const std::size_t target = movers_.size() / 4;
    if (glows_.size() > target) {
        glows_.resize(target);
    }
    while (glows_.size() < target) {
        glows_.push_back(spawnGlow());
    }
}

void DemoScene::setSpriteCount(std::uint32_t count) {
    if (count > DemoConfig::kMaxSprites) {
        throw std::invalid_argument("DemoScene: too many sprites");
    }
    if (movers_.size() > count) {
        movers_.resize(count);
    }
    movers_.reserve(count);
    while (movers_.size() < count) {
        movers_.push_back(spawnMover());
    }
    resizeGlows();
}

void DemoScene::update(float dt) {
    if (!(dt >= 0.0f) || !std::isfinite(dt)) {
        throw std::invalid_argument("DemoScene::update: dt must be finite and non-negative");
    }
    const Vec2 world = config_.worldSize;
    for (Mover& m : movers_) {
        m.position = m.position + m.velocity * dt;
        bounce(m.position.x, m.velocity.x, world.x);
        bounce(m.position.y, m.velocity.y, world.y);
        m.angle = std::remainder(m.angle + m.spin * dt, 2.0f * std::numbers::pi_v<float>);
    }
    for (Glow& g : glows_) {
        g.position = g.position + g.velocity * dt;
        bounce(g.position.x, g.velocity.x, world.x);
        bounce(g.position.y, g.velocity.y, world.y);
    }
    elapsed_ += dt;
}

void DemoScene::emit(SpriteBatcher& batcher, const ArtLibrary& art, TextureMode mode) const {
    // Floor: an opaque checkerboard. Submitted first but it is the layer, not
    // the order, that keeps it behind everything else.
    const SpriteSource tile = art.source(Shape::Square, mode);
    for (std::size_t row = 0; row < tileRows_; ++row) {
        for (std::size_t col = 0; col < tileColumns_; ++col) {
            Sprite s;
            s.texture = tile.texture;
            s.uv = tile.uv;
            s.position = {static_cast<float>(col) * config_.tileSize, static_cast<float>(row) * config_.tileSize};
            s.size = {config_.tileSize, config_.tileSize};
            s.origin = {0.0f, 0.0f};
            s.color = ((row + col) % 2 == 0) ? Color{34, 38, 52, 255} : Color{42, 47, 64, 255};
            s.layer = kTileLayer;
            s.blend = BlendMode::Opaque;
            batcher.submit(s);
        }
    }

    // Movers: five shapes interleaved at random, the worst case for batching.
    for (const Mover& m : movers_) {
        const SpriteSource src = art.source(m.shape, mode);
        Sprite s;
        s.texture = src.texture;
        s.uv = src.uv;
        s.position = m.position;
        s.size = {m.size, m.size};
        s.rotation = m.angle;
        s.color = m.color;
        s.layer = kMoverLayer;
        s.depth = m.depth;
        s.blend = BlendMode::Alpha;
        batcher.submit(s);
    }

    // Glows: additive, pulsing. Additive blending is order-independent, which
    // is why it's safe to batch these freely.
    const SpriteSource glow = art.source(Shape::Glow, mode);
    for (const Glow& g : glows_) {
        const float pulse = 0.55f + 0.45f * std::sin(elapsed_ * 2.0f + g.phase);
        Sprite s;
        s.texture = glow.texture;
        s.uv = glow.uv;
        s.position = g.position;
        s.size = {g.size * (0.8f + 0.2f * pulse), g.size * (0.8f + 0.2f * pulse)};
        s.color = {g.color.r, g.color.g, g.color.b, static_cast<std::uint8_t>(std::lround(110.0f * pulse))};
        s.layer = kGlowLayer;
        s.blend = BlendMode::Additive;
        batcher.submit(s);
    }
}

} // namespace sb
