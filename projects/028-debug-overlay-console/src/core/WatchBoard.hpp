#pragma once

#include <cstdint>
#include <format>
#include <string>
#include <string_view>
#include <vector>

namespace dbg {

// Immediate-mode debug values for the HUD. Any system can call
// `watch("player.vel", ...)` from anywhere in its update; the overlay draws
// whatever was posted. No registration, no ownership: if a system stops
// posting a key, the entry greys out and is eventually dropped.
//
// Order is first-posted order, so the HUD doesn't shuffle from frame to frame.
class WatchBoard {
public:
    struct Entry {
        std::string key;
        std::string value;
        std::uint64_t lastFrame = 0;
        bool stale = false; // not posted this frame
    };

    // `expireAfterFrames`: entries not posted for this many frames are removed.
    explicit WatchBoard(std::uint64_t expireAfterFrames = 120);

    // Call once per frame before systems post values.
    void beginFrame();

    void watch(std::string_view key, std::string value);

    template <typename... Args>
    void watchf(std::string_view key, std::format_string<Args...> fmt, Args&&... args) {
        watch(key, std::format(fmt, std::forward<Args>(args)...));
    }

    const std::vector<Entry>& entries() const { return entries_; }
    std::uint64_t frame() const { return frame_; }

private:
    std::vector<Entry> entries_;
    std::uint64_t frame_ = 0;
    std::uint64_t expireAfter_;
};

} // namespace dbg
