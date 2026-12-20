#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

namespace sb {

// Stable least-significant-digit radix sort of 64-bit keys, returning the
// permutation (indices into the input) rather than moving the payload.
//
// Why radix and not std::sort for a sprite batcher:
//  - O(n) with a small constant: 8 byte-sized passes instead of n log n
//    comparisons, and every pass is a linear, cache-friendly scan.
//  - Stable for free, which is what lets the sort key omit a sequence number.
//  - Passes whose byte is identical across all keys are skipped. A frame that
//    only uses layer and texture bits (the common case) does 2-3 passes.
//
// Buffers are kept between calls so a steady-state frame allocates nothing.
class RadixSorter {
public:
    // Returns indices i such that keys[indices[0]] <= keys[indices[1]] <= ...
    // The span is valid until the next call to sort().
    std::span<const std::uint32_t> sort(std::span<const std::uint64_t> keys);

    // Number of scatter passes the last sort() actually performed (0..8).
    unsigned lastPassCount() const { return passes_; }

    void reserve(std::size_t count);

private:
    std::vector<std::uint64_t> keysA_;
    std::vector<std::uint64_t> keysB_;
    std::vector<std::uint32_t> indexA_;
    std::vector<std::uint32_t> indexB_;
    unsigned passes_ = 0;
};

} // namespace sb
