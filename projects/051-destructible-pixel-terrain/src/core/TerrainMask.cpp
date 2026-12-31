#include "core/TerrainMask.hpp"

#include <bit>
#include <stdexcept>
#include <string>

namespace terrain {

namespace {

// Bits [lo, hi) of a word set, for 0 <= lo < hi <= 64.
std::uint64_t rangeMask(int lo, int hi) {
    const int n = hi - lo;
    const std::uint64_t bits = n >= 64 ? ~0ULL : ((1ULL << n) - 1ULL);
    return bits << lo;
}

// Visits the words covering columns [x0, x1) of one row (already clipped),
// passing the word index offset and the mask of covered bits in that word.
template <class F>
void forEachWordInSpan(int x0, int x1, F&& f) {
    const int firstWord = x0 >> 6;
    const int lastWord = (x1 - 1) >> 6;
    for (int w = firstWord; w <= lastWord; ++w) {
        const int base = w * 64;
        const int lo = std::max(x0, base) - base;
        const int hi = std::min(x1, base + 64) - base;
        f(w, base, rangeMask(lo, hi));
    }
}

} // namespace

TerrainMask::TerrainMask(int width, int height, int dirtyMargin)
    : width_(width),
      height_(height),
      wordsPerRow_((width + 63) / 64),
      dirtyMargin_(dirtyMargin),
      chunkCols_((width + kChunkSize - 1) / kChunkSize),
      chunkRows_((height + kChunkSize - 1) / kChunkSize) {
    if (width < 1 || height < 1 || width > kMaxDimension || height > kMaxDimension) {
        throw std::invalid_argument("terrain size must be 1.." + std::to_string(kMaxDimension) +
                                    " in each dimension, got " + std::to_string(width) + "x" +
                                    std::to_string(height));
    }
    if (dirtyMargin < 0) throw std::invalid_argument("dirtyMargin must be >= 0");
    const auto words = static_cast<std::size_t>(wordsPerRow_) * static_cast<std::size_t>(height_);
    solid_.assign(words, 0);
    fixed_.assign(words, 0);
    dirtyFlags_.assign(static_cast<std::size_t>(chunkCols_ * chunkRows_), 0);
}

bool TerrainMask::solid(int x, int y) const {
    if (!inBounds(x, y)) return false;
    return (solid_[wordIndex(x, y)] >> (x & 63)) & 1ULL;
}

bool TerrainMask::fixed(int x, int y) const {
    if (!inBounds(x, y)) return false;
    return (fixed_[wordIndex(x, y)] >> (x & 63)) & 1ULL;
}

bool TerrainMask::setSolid(int x, int y, bool value) {
    if (!inBounds(x, y)) return false;
    const std::size_t i = wordIndex(x, y);
    const std::uint64_t bit = 1ULL << (x & 63);
    const std::uint64_t before = solid_[i];
    if (value) {
        solid_[i] |= bit;
    } else {
        solid_[i] &= ~(bit & ~fixed_[i]);
    }
    if (solid_[i] == before) return false;
    markDirty({x, y, 1, 1});
    return true;
}

void TerrainMask::setFixed(int x, int y) {
    if (!inBounds(x, y)) return;
    const std::size_t i = wordIndex(x, y);
    const std::uint64_t bit = 1ULL << (x & 63);
    solid_[i] |= bit;
    fixed_[i] |= bit;
    markDirty({x, y, 1, 1});
}

int TerrainMask::carveSpan(int y, int x0, int x1, std::vector<Pixel>* removed) {
    if (y < 0 || y >= height_) return 0;
    x0 = std::max(x0, 0);
    x1 = std::min(x1, width_);
    if (x0 >= x1) return 0;
    const std::size_t row = static_cast<std::size_t>(y) * static_cast<std::size_t>(wordsPerRow_);
    int count = 0;
    forEachWordInSpan(x0, x1, [&](int w, int base, std::uint64_t mask) {
        std::uint64_t& word = solid_[row + static_cast<std::size_t>(w)];
        const std::uint64_t clear = word & mask & ~fixed_[row + static_cast<std::size_t>(w)];
        if (clear == 0) return;
        count += std::popcount(clear);
        if (removed) {
            for (std::uint64_t bits = clear; bits != 0; bits &= bits - 1) {
                removed->push_back({base + std::countr_zero(bits), y});
            }
        }
        word &= ~clear;
    });
    if (count > 0) markDirty({x0, y, x1 - x0, 1});
    return count;
}

int TerrainMask::fillSpan(int y, int x0, int x1) {
    if (y < 0 || y >= height_) return 0;
    x0 = std::max(x0, 0);
    x1 = std::min(x1, width_);
    if (x0 >= x1) return 0;
    const std::size_t row = static_cast<std::size_t>(y) * static_cast<std::size_t>(wordsPerRow_);
    int count = 0;
    forEachWordInSpan(x0, x1, [&](int w, int, std::uint64_t mask) {
        std::uint64_t& word = solid_[row + static_cast<std::size_t>(w)];
        count += std::popcount(mask & ~word);
        word |= mask;
    });
    if (count > 0) markDirty({x0, y, x1 - x0, 1});
    return count;
}

int TerrainMask::countSolidInSpan(int y, int x0, int x1) const {
    if (y < 0 || y >= height_) return 0;
    x0 = std::max(x0, 0);
    x1 = std::min(x1, width_);
    if (x0 >= x1) return 0;
    const std::size_t row = static_cast<std::size_t>(y) * static_cast<std::size_t>(wordsPerRow_);
    int count = 0;
    forEachWordInSpan(x0, x1, [&](int w, int, std::uint64_t mask) {
        count += std::popcount(solid_[row + static_cast<std::size_t>(w)] & mask);
    });
    return count;
}

int TerrainMask::carveCircle(Vec2 c, float r, std::vector<Pixel>* removed) {
    int count = 0;
    forEachCircleSpan(c, r, [&](int y, int x0, int x1) { count += carveSpan(y, x0, x1, removed); });
    return count;
}

int TerrainMask::fillCircle(Vec2 c, float r) {
    int count = 0;
    forEachCircleSpan(c, r, [&](int y, int x0, int x1) { count += fillSpan(y, x0, x1); });
    return count;
}

int TerrainMask::countSolid() const {
    int count = 0;
    for (std::uint64_t w : solid_) count += std::popcount(w);
    return count;
}

int TerrainMask::countFixed() const {
    int count = 0;
    for (std::uint64_t w : fixed_) count += std::popcount(w);
    return count;
}

std::uint64_t TerrainMask::hash() const {
    std::uint64_t h = 0xcbf29ce484222325ULL;
    auto mix = [&h](std::uint64_t v) {
        for (int i = 0; i < 8; ++i) {
            h ^= (v >> (i * 8)) & 0xFFULL;
            h *= 0x100000001b3ULL;
        }
    };
    mix(static_cast<std::uint64_t>(width_));
    mix(static_cast<std::uint64_t>(height_));
    for (std::uint64_t w : solid_) mix(w);
    for (std::uint64_t w : fixed_) mix(w);
    return h;
}

void TerrainMask::markDirty(IRect r) {
    r = {r.x - dirtyMargin_, r.y - dirtyMargin_, r.w + 2 * dirtyMargin_, r.h + 2 * dirtyMargin_};
    r = intersect(r, {0, 0, width_, height_});
    if (r.empty()) return;
    const int cx0 = r.x / kChunkSize;
    const int cy0 = r.y / kChunkSize;
    const int cx1 = (r.right() - 1) / kChunkSize;
    const int cy1 = (r.bottom() - 1) / kChunkSize;
    for (int cy = cy0; cy <= cy1; ++cy) {
        for (int cx = cx0; cx <= cx1; ++cx) {
            const int idx = cy * chunkCols_ + cx;
            if (dirtyFlags_[static_cast<std::size_t>(idx)] == 0) {
                dirtyFlags_[static_cast<std::size_t>(idx)] = 1;
                dirtyList_.push_back(idx);
            }
        }
    }
}

void TerrainMask::markAllDirty() { markDirty({0, 0, width_, height_}); }

std::vector<IRect> TerrainMask::takeDirtyRegions() {
    std::vector<IRect> out;
    out.reserve(dirtyList_.size());
    const IRect bounds{0, 0, width_, height_};
    for (int idx : dirtyList_) {
        dirtyFlags_[static_cast<std::size_t>(idx)] = 0;
        const int cx = idx % chunkCols_;
        const int cy = idx / chunkCols_;
        out.push_back(intersect({cx * kChunkSize, cy * kChunkSize, kChunkSize, kChunkSize}, bounds));
    }
    dirtyList_.clear();
    return out;
}

} // namespace terrain
