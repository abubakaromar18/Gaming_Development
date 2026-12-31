#pragma once

#include <cstdint>
#include <vector>

#include "core/Math.hpp"

namespace terrain {

// The destructible world: one bit per pixel ("is there ground here?"), packed
// 64 pixels to a word, row by row. A second mask marks indestructible bedrock.
//
// Packing matters. A 2048×1024 map is 256 KiB instead of 2 MiB of bytes, a
// crater clears up to 64 pixels per AND instruction, and "how much ground is
// under this circle?" is a handful of popcounts. Everything that changes the
// mask records which 64×64 chunks it touched, so a renderer can re-upload just
// those parts of its texture.
class TerrainMask {
public:
    static constexpr int kChunkSize = 64;
    static constexpr int kMaxDimension = 16384;

    // dirtyMargin widens every recorded change by that many pixels, for
    // renderers whose colouring of a pixel depends on its neighbours.
    // Throws std::invalid_argument for sizes outside 1..kMaxDimension.
    TerrainMask(int width, int height, int dirtyMargin = 0);

    int width() const { return width_; }
    int height() const { return height_; }
    bool inBounds(int x, int y) const { return x >= 0 && y >= 0 && x < width_ && y < height_; }

    // Out-of-bounds cells read as air: bodies can fly off the sides and the
    // top, and fall out of the bottom (into the water).
    bool solid(int x, int y) const;
    bool fixed(int x, int y) const;

    // Single-pixel edits; out-of-bounds writes are ignored. Clearing a fixed
    // pixel does nothing: bedrock can't be destroyed. Returns true if changed.
    bool setSolid(int x, int y, bool value);
    // Makes the pixel solid and indestructible.
    void setFixed(int x, int y);

    // Row-span edits over columns [x0, x1), clipped to the map. Return the
    // number of pixels that actually changed. `removed`, if given, receives
    // the coordinates of every cleared pixel (used to spawn debris).
    int carveSpan(int y, int x0, int x1, std::vector<Pixel>* removed = nullptr);
    int fillSpan(int y, int x0, int x1);
    int countSolidInSpan(int y, int x0, int x1) const;

    // Pixels whose centres lie within radius r of c.
    int carveCircle(Vec2 c, float r, std::vector<Pixel>* removed = nullptr);
    int fillCircle(Vec2 c, float r);

    int countSolid() const;
    int countFixed() const;

    // Content hash (FNV-1a over the words), for determinism checks.
    std::uint64_t hash() const;

    // Dirty-chunk tracking. takeDirtyRegions returns each changed chunk's
    // rectangle (clipped to the map) once, then forgets it.
    int chunkColumns() const { return chunkCols_; }
    int chunkRows() const { return chunkRows_; }
    void markDirty(IRect r);
    void markAllDirty();
    std::size_t dirtyChunkCount() const { return dirtyList_.size(); }
    std::vector<IRect> takeDirtyRegions();

private:
    std::size_t wordIndex(int x, int y) const {
        return static_cast<std::size_t>(y) * static_cast<std::size_t>(wordsPerRow_) +
               static_cast<std::size_t>(x >> 6);
    }

    int width_;
    int height_;
    int wordsPerRow_;
    int dirtyMargin_;
    int chunkCols_;
    int chunkRows_;
    std::vector<std::uint64_t> solid_;
    std::vector<std::uint64_t> fixed_;
    std::vector<std::uint8_t> dirtyFlags_;
    std::vector<int> dirtyList_;
};

} // namespace terrain
