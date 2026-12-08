#include "core/WatchBoard.hpp"

#include <algorithm>
#include <stdexcept>

namespace dbg {

WatchBoard::WatchBoard(std::uint64_t expireAfterFrames) : expireAfter_(expireAfterFrames) {
    if (expireAfter_ == 0) {
        throw std::invalid_argument("watch expiry must be at least one frame");
    }
}

void WatchBoard::beginFrame() {
    ++frame_;
    std::erase_if(entries_, [this](const Entry& e) { return frame_ - e.lastFrame > expireAfter_; });
    for (Entry& e : entries_) {
        e.stale = e.lastFrame != frame_;
    }
}

void WatchBoard::watch(std::string_view key, std::string value) {
    // Linear search: a HUD shows a few dozen entries at most, and a flat
    // vector keeps insertion order and is cache-friendly to draw.
    const auto it = std::find_if(entries_.begin(), entries_.end(),
                                 [key](const Entry& e) { return e.key == key; });
    if (it != entries_.end()) {
        it->value = std::move(value);
        it->lastFrame = frame_;
        it->stale = false;
        return;
    }
    entries_.push_back({std::string(key), std::move(value), frame_, false});
}

} // namespace dbg
