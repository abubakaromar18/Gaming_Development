#pragma once

#include "core/Camera2D.hpp"
#include "core/Math.hpp"
#include "core/RadixSort.hpp"
#include "core/SortKey.hpp"
#include "core/Sprite.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>
#include <vector>

namespace sb {

// Interleaved vertex: position (screen pixels), color, texture coordinate.
// 20 bytes, the same field order SDL_Vertex uses, so the platform layer can
// pass strided pointers into this array straight to SDL_RenderGeometryRaw.
struct Vertex {
    float x = 0.0f;
    float y = 0.0f;
    Color color{};
    float u = 0.0f;
    float v = 0.0f;
};

// One draw call: a run of consecutive quads that share texture and blend.
struct Batch {
    TextureId texture = kInvalidTexture;
    BlendMode blend = BlendMode::Alpha;
    std::uint32_t firstVertex = 0;
    std::uint32_t spriteCount = 0;

    std::uint32_t vertexCount() const { return spriteCount * 4; }
    std::uint32_t indexCount() const { return spriteCount * 6; }
};

// Why the batcher had to start a new draw call. Tracking this is how you
// find out *what* to fix: texture breaks call for an atlas, blend breaks for
// grouping by blend mode, capacity breaks for a bigger buffer.
enum class BatchBreak : std::uint8_t { Texture = 0, Blend = 1, Capacity = 2 };
inline constexpr std::size_t kBatchBreakCount = 3;

constexpr std::string_view toString(BatchBreak reason) {
    switch (reason) {
        case BatchBreak::Texture: return "texture";
        case BatchBreak::Blend: return "blend";
        case BatchBreak::Capacity: return "capacity";
    }
    return "?";
}

struct BatchStats {
    std::uint32_t submitted = 0;   // sprites handed to submit()
    std::uint32_t culled = 0;      // rejected because they were off screen
    std::uint32_t drawn = 0;       // quads written to the vertex buffer
    std::uint32_t batches = 0;     // draw calls
    unsigned sortPasses = 0;       // radix passes performed (0 for std sort)
    std::array<std::uint32_t, kBatchBreakCount> breaks{};

    std::uint32_t breakCount(BatchBreak reason) const {
        return breaks[static_cast<std::size_t>(reason)];
    }
};

// Everything the backend needs for a frame: one vertex buffer and a list of
// draw ranges into it. Index data is not per frame; see quadIndices().
struct FrameGeometry {
    std::vector<Vertex> vertices;
    std::vector<Batch> batches;
    BatchStats stats;
};

enum class SortAlgorithm : std::uint8_t { Radix, StdStable };

struct BatcherConfig {
    SortMode sortMode = SortMode::Texture;
    SortAlgorithm algorithm = SortAlgorithm::Radix;
    // 16384 quads = 65536 vertices, the most a 16-bit index buffer can address.
    std::uint32_t maxSpritesPerBatch = 16384;
    bool culling = true;

    static constexpr std::uint32_t kMaxSpritesPerBatchLimit = 1u << 20;

    // Throws std::invalid_argument if maxSpritesPerBatch is 0 or above the limit.
    void validate() const;
};

// Collects sprites between begin() and end(), then sorts them by a packed
// key and emits the fewest draw calls the sort order allows.
//
//   batcher.begin(camera);
//   for (auto& s : sprites) batcher.submit(s);
//   const FrameGeometry& frame = batcher.end();   // hand to the backend
//
// All buffers are retained between frames, so once a frame of a given size
// has been seen, later frames of that size do not allocate.
class SpriteBatcher {
public:
    explicit SpriteBatcher(BatcherConfig config = {});

    // Throws std::logic_error mid-frame and std::invalid_argument for a bad config.
    void setConfig(const BatcherConfig& config);
    const BatcherConfig& config() const { return config_; }

    void reserve(std::size_t sprites);

    // Throws std::logic_error if a frame is already open.
    void begin(const Camera2D& camera);

    // Transforms, culls and records a sprite. Throws std::logic_error outside
    // begin()/end() and std::invalid_argument for an invalid texture or
    // non-finite geometry.
    void submit(const Sprite& sprite);

    // Sorts and builds batches. The reference stays valid until the next begin().
    // Throws std::logic_error if no frame is open.
    const FrameGeometry& end();

    bool inFrame() const { return inFrame_; }

    // The same six indices per quad (two triangles: 0-1-2, 2-3-0), sized for a
    // full batch. Because every batch is a run of quads starting at its own
    // firstVertex, every batch can share this one immutable index buffer.
    std::span<const std::uint32_t> quadIndices() const { return quadIndices_; }

private:
    // A sprite after transform and culling: everything end() needs to write
    // its four vertices, in screen space, plus the state that decides batching.
    struct Command {
        std::array<Vec2, 4> corners;  // TL, TR, BR, BL
        UvRect uv;
        Color color;
        TextureId texture;
        BlendMode blend;
    };

    void rebuildQuadIndices();
    std::span<const std::uint32_t> sortedOrder();

    BatcherConfig config_;
    Camera2D camera_{{1.0f, 1.0f}};
    Aabb view_{};
    bool inFrame_ = false;
    std::uint32_t submitted_ = 0;
    std::uint32_t culled_ = 0;

    std::vector<Command> commands_;
    std::vector<std::uint64_t> keys_;
    std::vector<std::uint32_t> stdOrder_;
    std::vector<std::uint32_t> quadIndices_;
    RadixSorter radix_;
    FrameGeometry frame_;
};

} // namespace sb
