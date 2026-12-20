#include "core/RadixSort.hpp"

#include <array>
#include <limits>
#include <numeric>
#include <stdexcept>
#include <utility>

namespace sb {

namespace {

constexpr unsigned kDigitBits = 8;
constexpr unsigned kPasses = 64 / kDigitBits;
constexpr std::size_t kBuckets = std::size_t{1} << kDigitBits;

constexpr std::size_t digit(std::uint64_t key, unsigned pass) {
    return static_cast<std::size_t>((key >> (pass * kDigitBits)) & (kBuckets - 1));
}

} // namespace

void RadixSorter::reserve(std::size_t count) {
    keysA_.reserve(count);
    keysB_.reserve(count);
    indexA_.reserve(count);
    indexB_.reserve(count);
}

std::span<const std::uint32_t> RadixSorter::sort(std::span<const std::uint64_t> keys) {
    const std::size_t n = keys.size();
    if (n > std::numeric_limits<std::uint32_t>::max()) {
        throw std::length_error("RadixSorter: too many keys for 32-bit indices");
    }
    passes_ = 0;

    keysA_.assign(keys.begin(), keys.end());
    indexA_.resize(n);
    std::iota(indexA_.begin(), indexA_.end(), std::uint32_t{0});
    if (n < 2) {
        return {indexA_.data(), n};
    }
    keysB_.resize(n);
    indexB_.resize(n);

    // One read of the input builds the histograms for all eight passes.
    std::array<std::array<std::uint32_t, kBuckets>, kPasses> histograms{};
    for (const std::uint64_t key : keysA_) {
        for (unsigned pass = 0; pass < kPasses; ++pass) {
            ++histograms[pass][digit(key, pass)];
        }
    }

    std::uint64_t* srcKeys = keysA_.data();
    std::uint64_t* dstKeys = keysB_.data();
    std::uint32_t* srcIndex = indexA_.data();
    std::uint32_t* dstIndex = indexB_.data();

    for (unsigned pass = 0; pass < kPasses; ++pass) {
        auto& histogram = histograms[pass];
        // If every key has the same digit here, this pass would be a copy.
        if (histogram[digit(srcKeys[0], pass)] == n) {
            continue;
        }

        // Exclusive prefix sum turns counts into each bucket's write offset.
        std::uint32_t offset = 0;
        for (auto& count : histogram) {
            const std::uint32_t c = count;
            count = offset;
            offset += c;
        }

        // Scatter in input order; equal digits keep their relative order,
        // which is what makes LSD radix sort stable.
        for (std::size_t i = 0; i < n; ++i) {
            const std::uint32_t slot = histogram[digit(srcKeys[i], pass)]++;
            dstKeys[slot] = srcKeys[i];
            dstIndex[slot] = srcIndex[i];
        }
        std::swap(srcKeys, dstKeys);
        std::swap(srcIndex, dstIndex);
        ++passes_;
    }
    return {srcIndex, n};
}

} // namespace sb
