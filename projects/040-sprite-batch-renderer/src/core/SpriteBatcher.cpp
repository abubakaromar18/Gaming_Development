#include "core/SpriteBatcher.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <numeric>
#include <optional>
#include <stdexcept>
#include <utility>

namespace sb {

namespace {

bool isFinite(Vec2 v) { return std::isfinite(v.x) && std::isfinite(v.y); }

Aabb boundsOf(const std::array<Vec2, 4>& p) {
    Aabb box{p[0].x, p[0].y, p[0].x, p[0].y};
    for (std::size_t i = 1; i < p.size(); ++i) {
        box.minX = std::min(box.minX, p[i].x);
        box.minY = std::min(box.minY, p[i].y);
        box.maxX = std::max(box.maxX, p[i].x);
        box.maxY = std::max(box.maxY, p[i].y);
    }
    return box;
}

// The open batch can take the next quad only if the GPU state matches and
// there is room. Texture is checked first because it is the costliest switch.
std::optional<BatchBreak> breakReason(const Batch& open, TextureId texture, BlendMode blend,
                                      std::uint32_t capacity) {
    if (texture != open.texture) {
        return BatchBreak::Texture;
    }
    if (blend != open.blend) {
        return BatchBreak::Blend;
    }
    if (open.spriteCount == capacity) {
        return BatchBreak::Capacity;
    }
    return std::nullopt;
}

} // namespace

void BatcherConfig::validate() const {
    if (maxSpritesPerBatch == 0 || maxSpritesPerBatch > kMaxSpritesPerBatchLimit) {
        throw std::invalid_argument("BatcherConfig: maxSpritesPerBatch must be in [1, 2^20]");
    }
}

SpriteBatcher::SpriteBatcher(BatcherConfig config) : config_(config) {
    config_.validate();
    rebuildQuadIndices();
}

void SpriteBatcher::setConfig(const BatcherConfig& config) {
    if (inFrame_) {
        throw std::logic_error("SpriteBatcher: cannot change config between begin() and end()");
    }
    config.validate();
    const bool resize = config.maxSpritesPerBatch != config_.maxSpritesPerBatch;
    config_ = config;
    if (resize) {
        rebuildQuadIndices();
    }
}

void SpriteBatcher::reserve(std::size_t sprites) {
    commands_.reserve(sprites);
    keys_.reserve(sprites);
    stdOrder_.reserve(sprites);
    frame_.vertices.reserve(sprites * 4);
    radix_.reserve(sprites);
}

void SpriteBatcher::rebuildQuadIndices() {
    quadIndices_.resize(static_cast<std::size_t>(config_.maxSpritesPerBatch) * 6);
    for (std::uint32_t q = 0; q < config_.maxSpritesPerBatch; ++q) {
        const std::uint32_t v = q * 4;
        const std::size_t i = static_cast<std::size_t>(q) * 6;
        quadIndices_[i + 0] = v + 0;
        quadIndices_[i + 1] = v + 1;
        quadIndices_[i + 2] = v + 2;
        quadIndices_[i + 3] = v + 2;
        quadIndices_[i + 4] = v + 3;
        quadIndices_[i + 5] = v + 0;
    }
}

void SpriteBatcher::begin(const Camera2D& camera) {
    if (inFrame_) {
        throw std::logic_error("SpriteBatcher: begin() called twice without end()");
    }
    camera_ = camera;
    view_ = camera.visibleWorldBounds();
    commands_.clear();
    keys_.clear();
    submitted_ = 0;
    culled_ = 0;
    inFrame_ = true;
}

void SpriteBatcher::submit(const Sprite& s) {
    if (!inFrame_) {
        throw std::logic_error("SpriteBatcher: submit() outside begin()/end()");
    }
    if (s.texture == kInvalidTexture) {
        throw std::invalid_argument("SpriteBatcher: sprite has no texture");
    }
    if (!isFinite(s.position) || !isFinite(s.size) || !isFinite(s.origin) ||
        !std::isfinite(s.rotation)) {
        throw std::invalid_argument("SpriteBatcher: sprite geometry must be finite");
    }
    if (commands_.size() >= std::numeric_limits<std::uint32_t>::max() / 4) {
        throw std::length_error("SpriteBatcher: too many sprites in one frame");
    }
    ++submitted_;

    // Quad corners relative to the pivot, then rotated and translated into
    // world space. The unrotated fast path skips the trig entirely, which is
    // the common case for tiles and UI.
    const float x0 = -s.origin.x * s.size.x;
    const float y0 = -s.origin.y * s.size.y;
    const float x1 = x0 + s.size.x;
    const float y1 = y0 + s.size.y;
    const Vec2 p = s.position;

    std::array<Vec2, 4> world;
    if (s.rotation == 0.0f) {
        world = {{{p.x + x0, p.y + y0}, {p.x + x1, p.y + y0}, {p.x + x1, p.y + y1}, {p.x + x0, p.y + y1}}};
    } else {
        const float c = std::cos(s.rotation);
        const float sn = std::sin(s.rotation);
        const auto rotate = [&](float lx, float ly) {
            return Vec2{p.x + lx * c - ly * sn, p.y + lx * sn + ly * c};
        };
        world = {{rotate(x0, y0), rotate(x1, y0), rotate(x1, y1), rotate(x0, y1)}};
    }

    // Culling before sorting means off-screen sprites cost a transform and a
    // box test, but never a sort slot, a vertex write or a GPU upload.
    if (config_.culling && !boundsOf(world).overlaps(view_)) {
        ++culled_;
        return;
    }

    UvRect uv = s.uv;
    if (s.flipX) {
        std::swap(uv.u0, uv.u1);
    }
    if (s.flipY) {
        std::swap(uv.v0, uv.v1);
    }

    Command cmd{};
    for (std::size_t i = 0; i < world.size(); ++i) {
        cmd.corners[i] = camera_.worldToScreen(world[i]);
    }
    cmd.uv = uv;
    cmd.color = s.color;
    cmd.texture = s.texture;
    cmd.blend = s.blend;
    commands_.push_back(cmd);
    keys_.push_back(makeSortKey(config_.sortMode, s.layer, s.depth, s.blend, s.texture));
}

std::span<const std::uint32_t> SpriteBatcher::sortedOrder() {
    if (config_.algorithm == SortAlgorithm::Radix) {
        return radix_.sort(keys_);
    }
    stdOrder_.resize(keys_.size());
    std::iota(stdOrder_.begin(), stdOrder_.end(), std::uint32_t{0});
    std::stable_sort(stdOrder_.begin(), stdOrder_.end(),
                     [this](std::uint32_t a, std::uint32_t b) { return keys_[a] < keys_[b]; });
    return stdOrder_;
}

const FrameGeometry& SpriteBatcher::end() {
    if (!inFrame_) {
        throw std::logic_error("SpriteBatcher: end() without begin()");
    }
    inFrame_ = false;

    const std::span<const std::uint32_t> order = sortedOrder();

    frame_.batches.clear();
    frame_.vertices.resize(commands_.size() * 4);
    frame_.stats = BatchStats{};

    // Walk the sorted sprites once. A new batch starts only when the GPU state
    // changes (texture or blend) or the current batch is full; everything else
    // is appended to the open batch. The sort is what makes those runs long.
    Vertex* out = frame_.vertices.data();
    std::uint32_t written = 0;
    for (const std::uint32_t index : order) {
        const Command& c = commands_[index];

        if (frame_.batches.empty()) {
            frame_.batches.push_back({c.texture, c.blend, 0, 0});
        } else {
            const std::optional<BatchBreak> reason =
                breakReason(frame_.batches.back(), c.texture, c.blend, config_.maxSpritesPerBatch);
            if (reason) {
                ++frame_.stats.breaks[static_cast<std::size_t>(*reason)];
                frame_.batches.push_back({c.texture, c.blend, written * 4, 0});
            }
        }
        ++frame_.batches.back().spriteCount;

        out[0] = {c.corners[0].x, c.corners[0].y, c.color, c.uv.u0, c.uv.v0};
        out[1] = {c.corners[1].x, c.corners[1].y, c.color, c.uv.u1, c.uv.v0};
        out[2] = {c.corners[2].x, c.corners[2].y, c.color, c.uv.u1, c.uv.v1};
        out[3] = {c.corners[3].x, c.corners[3].y, c.color, c.uv.u0, c.uv.v1};
        out += 4;
        ++written;
    }

    frame_.stats.submitted = submitted_;
    frame_.stats.culled = culled_;
    frame_.stats.drawn = written;
    frame_.stats.batches = static_cast<std::uint32_t>(frame_.batches.size());
    frame_.stats.sortPasses = config_.algorithm == SortAlgorithm::Radix ? radix_.lastPassCount() : 0;
    return frame_;
}

} // namespace sb
