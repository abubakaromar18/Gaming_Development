#pragma once

#include <cstddef>
#include <vector>

namespace dbg {

// Rolling window of frame times backing the HUD numbers and the frame-time
// graph. Frame *time* (ms) is what you profile: FPS is non-linear (going from
// 60 to 50 FPS costs 3.3 ms, from 30 to 20 costs 16.7 ms) and averages hide
// the single long frames players actually feel as stutter, which is why the
// overlay also reports the worst frame and the 99th percentile.
class FrameStats {
public:
    explicit FrameStats(std::size_t capacity = 240);

    // Records one frame's duration in seconds. Throws std::invalid_argument on
    // negative or non-finite input.
    void push(double seconds);
    void clear();

    std::size_t capacity() const { return samples_.size(); }
    std::size_t count() const { return count_; }
    bool empty() const { return count_ == 0; }

    // i = 0 is the oldest sample in the window, count()-1 the newest.
    double at(std::size_t i) const;
    double latest() const;

    double average() const; // O(1): running sum
    double min() const;
    double max() const;
    double fps() const;     // 1 / average
    // Nearest-rank percentile, p in [0, 100].
    double percentile(double p) const;
    // Frames in the window longer than `thresholdSeconds`.
    std::size_t countOver(double thresholdSeconds) const;

    // Vertical scale for the graph: the smallest whole multiple of `budget`
    // that fits every sample, but at least 2x budget so the budget line sits
    // at a stable height instead of jumping with every hitch.
    double graphCeiling(double budgetSeconds) const;

private:
    std::vector<double> samples_;
    std::size_t head_ = 0;  // next write position
    std::size_t count_ = 0;
    double sum_ = 0.0;
};

} // namespace dbg
