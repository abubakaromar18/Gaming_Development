#include "core/Islands.hpp"

#include <limits>
#include <stdexcept>

namespace terrain {

std::vector<Island> IslandFinder::findFloating(const TerrainMask& mask, IRect region, int maxPixels) {
    if (maxPixels < 1) throw std::invalid_argument("maxPixels must be >= 1");
    const int w = mask.width();
    const int h = mask.height();
    const auto cells = static_cast<std::size_t>(w) * static_cast<std::size_t>(h);
    if (stamps_.size() != cells) {
        stamps_.assign(cells, 0);
        nextStamp_ = 1;
    }
    // A search can use at most one stamp per pixel of its region; restart the
    // numbering well before the counter could wrap.
    const auto regionCells = static_cast<std::uint64_t>(std::max(region.w, 0)) *
                             static_cast<std::uint64_t>(std::max(region.h, 0));
    if (static_cast<std::uint64_t>(nextStamp_) + regionCells >= std::numeric_limits<std::uint32_t>::max()) {
        std::fill(stamps_.begin(), stamps_.end(), 0);
        nextStamp_ = 1;
    }

    region = intersect(region, {0, 0, w, h});
    const std::uint32_t searchStart = nextStamp_;
    lastVisited_ = 0;
    std::vector<Island> islands;

    auto index = [w](int x, int y) { return static_cast<std::size_t>(y) * static_cast<std::size_t>(w) + static_cast<std::size_t>(x); };

    for (int sy = region.y; sy < region.bottom(); ++sy) {
        for (int sx = region.x; sx < region.right(); ++sx) {
            if (!mask.solid(sx, sy) || stamps_[index(sx, sy)] >= searchStart) continue;

            // Flood fill one component with a fresh stamp.
            const std::uint32_t stamp = nextStamp_++;
            bool anchored = false;
            Island island;
            int minX = sx, maxX = sx, minY = sy, maxY = sy;
            stack_.clear();
            stack_.push_back({sx, sy});
            stamps_[index(sx, sy)] = stamp;

            while (!stack_.empty() && !anchored) {
                const Pixel p = stack_.back();
                stack_.pop_back();
                island.pixels.push_back(p);
                minX = std::min(minX, p.x);
                maxX = std::max(maxX, p.x);
                minY = std::min(minY, p.y);
                maxY = std::max(maxY, p.y);
                if (mask.fixed(p.x, p.y) || p.y == h - 1 ||
                    static_cast<int>(island.pixels.size()) > maxPixels) {
                    anchored = true;
                    break;
                }
                const Pixel neighbours[4] = {{p.x + 1, p.y}, {p.x - 1, p.y}, {p.x, p.y + 1}, {p.x, p.y - 1}};
                for (const Pixel n : neighbours) {
                    if (!mask.solid(n.x, n.y)) continue;
                    const std::uint32_t s = stamps_[index(n.x, n.y)];
                    if (s == stamp) continue;
                    if (s >= searchStart) {
                        // Reached a component an earlier fill of this search
                        // stopped in early: that fill only stops on an anchor.
                        anchored = true;
                        break;
                    }
                    stamps_[index(n.x, n.y)] = stamp;
                    stack_.push_back(n);
                }
            }
            lastVisited_ += island.pixels.size() + stack_.size();
            if (!anchored) {
                island.bounds = {minX, minY, maxX - minX + 1, maxY - minY + 1};
                islands.push_back(std::move(island));
            }
        }
    }
    return islands;
}

std::vector<Island> IslandFinder::findAllFloating(const TerrainMask& mask) {
    return findFloating(mask, {0, 0, mask.width(), mask.height()},
                        mask.width() * mask.height());
}

int removeIslands(TerrainMask& mask, const std::vector<Island>& islands) {
    int removed = 0;
    for (const Island& island : islands) {
        for (const Pixel p : island.pixels) {
            if (mask.setSolid(p.x, p.y, false)) ++removed;
        }
    }
    return removed;
}

} // namespace terrain
