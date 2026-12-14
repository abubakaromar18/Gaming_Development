// The point of pooling: once the system is set up, a frame of particle work
// must never call the heap allocator. This binary replaces global operator
// new with a counting version and asserts the count stays at zero through a
// long, busy run that saturates the pool and churns emitter slots.

#include <catch2/catch_test_macros.hpp>

#include <atomic>
#include <cstdlib>
#include <new>
#include <vector>

#include "core/ParticleSystem.hpp"
#include "core/Presets.hpp"

namespace {
std::atomic<std::size_t> g_allocations{0};
}

void* operator new(std::size_t size) {
    g_allocations.fetch_add(1, std::memory_order_relaxed);
    if (void* p = std::malloc(size == 0 ? 1 : size)) return p;
    throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

using namespace fx;

TEST_CASE("simulating, spawning and recycling never allocates after setup") {
    ParticleSystem sys(2000, 32);
    std::vector<StyleId> ids;
    for (const EmitterConfig& c : presets::all()) ids.push_back(sys.addStyle(c));
    Rng rng(77);

    const std::size_t before = g_allocations.load();

    sys.play(ids[4], {200.0f, 600.0f});
    EmitterHandle fire = sys.play(ids[5], {600.0f, 600.0f});
    for (int frame = 0; frame < 60 * 60; ++frame) {  // one minute at 60 Hz
        if (frame % 4 == 0) {
            const StyleId burst = ids[static_cast<std::size_t>(frame / 4) % 4];
            sys.play(burst, {static_cast<float>(frame % 800), 300.0f});
        }
        sys.moveTo(fire, {600.0f + static_cast<float>(frame % 100), 600.0f});
        sys.update(1.0 / 60.0, rng);
        if (frame == 1800) {  // clear and restart, as a level change would
            sys.clear();
            fire = sys.play(ids[5], {600.0f, 600.0f});
        }
    }

    const std::size_t after = g_allocations.load();
    CHECK(sys.stats().highWater == 2000);  // the pool really was saturated
    CHECK(sys.stats().dropped > 0);
    CHECK(after - before == 0);
}
