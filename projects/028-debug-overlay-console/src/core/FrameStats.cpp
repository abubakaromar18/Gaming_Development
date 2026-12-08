#include "core/FrameStats.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace dbg {

FrameStats::FrameStats(std::size_t capacity) : samples_(capacity, 0.0) {
    if (capacity == 0) {
        throw std::invalid_argument("frame stats capacity must be > 0");
    }
}

void FrameStats::push(double seconds) {
    if (!std::isfinite(seconds) || seconds < 0.0) {
        throw std::invalid_argument("frame time must be finite and non-negative");
    }
    if (count_ == samples_.size()) {
        sum_ -= samples_[head_]; // evict the oldest
    } else {
        ++count_;
    }
    samples_[head_] = seconds;
    sum_ += seconds;
    head_ = (head_ + 1) % samples_.size();
    if (head_ == 0) {
        // Once per lap, rebuild the sum so floating-point error from millions
        // of add/subtract pairs can't accumulate over a long session.
        sum_ = 0.0;
        for (std::size_t i = 0; i < count_; ++i) sum_ += samples_[i];
    }
}

void FrameStats::clear() {
    head_ = 0;
    count_ = 0;
    sum_ = 0.0;
}

double FrameStats::at(std::size_t i) const {
    if (i >= count_) {
        throw std::out_of_range("frame sample index out of range");
    }
    const std::size_t oldest = (head_ + samples_.size() - count_) % samples_.size();
    return samples_[(oldest + i) % samples_.size()];
}

double FrameStats::latest() const { return empty() ? 0.0 : at(count_ - 1); }

double FrameStats::average() const {
    // Clamp guards against tiny negative drift from the running sum.
    return empty() ? 0.0 : std::max(0.0, sum_ / static_cast<double>(count_));
}

double FrameStats::min() const {
    double best = empty() ? 0.0 : at(0);
    for (std::size_t i = 0; i < count_; ++i) best = std::min(best, at(i));
    return best;
}

double FrameStats::max() const {
    double worst = 0.0;
    for (std::size_t i = 0; i < count_; ++i) worst = std::max(worst, at(i));
    return worst;
}

double FrameStats::fps() const {
    const double avg = average();
    return avg > 0.0 ? 1.0 / avg : 0.0;
}

double FrameStats::percentile(double p) const {
    if (p < 0.0 || p > 100.0) {
        throw std::invalid_argument("percentile must be in [0, 100]");
    }
    if (empty()) {
        return 0.0;
    }
    std::vector<double> sorted;
    sorted.reserve(count_);
    for (std::size_t i = 0; i < count_; ++i) sorted.push_back(at(i));
    // Nearest rank: the smallest value with at least p% of samples <= it.
    const auto rank = static_cast<std::size_t>(std::ceil(p / 100.0 * static_cast<double>(count_)));
    const std::size_t index = rank == 0 ? 0 : rank - 1;
    std::nth_element(sorted.begin(), sorted.begin() + static_cast<std::ptrdiff_t>(index), sorted.end());
    return sorted[index];
}

std::size_t FrameStats::countOver(double thresholdSeconds) const {
    std::size_t n = 0;
    for (std::size_t i = 0; i < count_; ++i) {
        if (at(i) > thresholdSeconds) ++n;
    }
    return n;
}

double FrameStats::graphCeiling(double budgetSeconds) const {
    if (!(budgetSeconds > 0.0)) {
        throw std::invalid_argument("frame budget must be > 0");
    }
    const double multiples = std::max(2.0, std::ceil(max() / budgetSeconds));
    return multiples * budgetSeconds;
}

} // namespace dbg
