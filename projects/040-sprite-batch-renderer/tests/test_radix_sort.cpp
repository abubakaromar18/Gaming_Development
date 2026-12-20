#include "core/RadixSort.hpp"
#include "core/Rng.hpp"

#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <numeric>
#include <vector>

using namespace sb;

namespace {

std::vector<std::uint32_t> referenceOrder(const std::vector<std::uint64_t>& keys) {
    std::vector<std::uint32_t> order(keys.size());
    std::iota(order.begin(), order.end(), std::uint32_t{0});
    std::stable_sort(order.begin(), order.end(), [&](auto a, auto b) { return keys[a] < keys[b]; });
    return order;
}

} // namespace

TEST_CASE("empty and single-element inputs") {
    RadixSorter sorter;
    CHECK(sorter.sort({}).empty());
    const std::vector<std::uint64_t> one{42};
    const auto order = sorter.sort(one);
    REQUIRE(order.size() == 1);
    CHECK(order[0] == 0);
    CHECK(sorter.lastPassCount() == 0);
}

TEST_CASE("matches std::stable_sort on random full-width keys") {
    Rng rng(7);
    std::vector<std::uint64_t> keys(20'000);
    for (auto& k : keys) {
        k = rng.next();
    }
    RadixSorter sorter;
    const auto order = sorter.sort(keys);
    const auto expected = referenceOrder(keys);
    CHECK(std::equal(order.begin(), order.end(), expected.begin(), expected.end()));
    CHECK(sorter.lastPassCount() == 8);
}

TEST_CASE("is stable when many keys are equal") {
    Rng rng(11);
    std::vector<std::uint64_t> keys(5'000);
    for (auto& k : keys) {
        k = static_cast<std::uint64_t>(rng.below(4)) << 56;  // only four distinct keys
    }
    RadixSorter sorter;
    const auto order = sorter.sort(keys);
    const auto expected = referenceOrder(keys);
    CHECK(std::equal(order.begin(), order.end(), expected.begin(), expected.end()));
}

TEST_CASE("skips passes whose byte is identical across all keys") {
    RadixSorter sorter;
    SECTION("all keys equal: no passes, identity order") {
        const std::vector<std::uint64_t> keys(100, 0xABCDEF);
        const auto order = sorter.sort(keys);
        CHECK(sorter.lastPassCount() == 0);
        for (std::uint32_t i = 0; i < order.size(); ++i) {
            CHECK(order[i] == i);
        }
    }
    SECTION("keys differing only in two bytes take two passes") {
        const std::vector<std::uint64_t> keys{(3ull << 56) | 9, (1ull << 56) | 2, (3ull << 56) | 1, 4};
        const auto order = sorter.sort(keys);
        CHECK(sorter.lastPassCount() == 2);
        CHECK(std::vector<std::uint32_t>(order.begin(), order.end()) == std::vector<std::uint32_t>{3, 1, 2, 0});
    }
}

TEST_CASE("one sorter can be reused with different sizes") {
    RadixSorter sorter;
    Rng rng(3);
    for (std::size_t n : {1000u, 10u, 3000u, 0u, 7u}) {
        std::vector<std::uint64_t> keys(n);
        for (auto& k : keys) {
            k = rng.next() & 0xFFFF'0000'FFFFull;
        }
        const auto order = sorter.sort(keys);
        const auto expected = referenceOrder(keys);
        CHECK(std::equal(order.begin(), order.end(), expected.begin(), expected.end()));
    }
}
