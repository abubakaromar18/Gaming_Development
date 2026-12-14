#include <catch2/catch_test_macros.hpp>

#include <algorithm>
#include <map>
#include <stdexcept>

#include "core/ParticlePool.hpp"
#include "core/Rng.hpp"

using namespace fx;

namespace {

ParticleInit tagged(float tag) {
    ParticleInit p;
    p.position = {tag, -tag};
    p.velocity = {tag * 2, 0};
    p.lifetime = tag + 1;
    p.style = static_cast<std::uint16_t>(tag);
    return p;
}

} // namespace

TEST_CASE("pool rejects zero capacity") { CHECK_THROWS_AS(ParticlePool(0), std::invalid_argument); }

TEST_CASE("spawn writes every column of the new particle") {
    ParticlePool pool(4);
    ParticleInit init = tagged(3);
    init.tint = {0.5f, 0.25f, 1.0f, 0.75f};
    init.startSize = 9;
    REQUIRE(pool.spawn(init));
    const auto c = pool.columns();
    REQUIRE(c.x.size() == 1);
    CHECK(c.x[0] == 3.0f);
    CHECK(c.y[0] == -3.0f);
    CHECK(c.vx[0] == 6.0f);
    CHECK(c.lifetime[0] == 4.0f);
    CHECK(c.startSize[0] == 9.0f);
    CHECK(c.size[0] == 9.0f);
    CHECK(c.tint[0].g == 0.25f);
    CHECK(c.style[0] == 3);
}

TEST_CASE("a full pool drops new particles and counts them") {
    ParticlePool pool(3);
    for (int i = 0; i < 3; ++i) CHECK(pool.spawn(tagged(static_cast<float>(i))));
    CHECK(pool.full());
    CHECK_FALSE(pool.spawn(tagged(9)));
    CHECK_FALSE(pool.spawn(tagged(9)));
    CHECK(pool.size() == 3);
    CHECK(pool.dropped() == 2);
}

TEST_CASE("kill swaps the last particle into the hole and keeps the rest packed") {
    ParticlePool pool(8);
    for (int i = 0; i < 5; ++i) pool.spawn(tagged(static_cast<float>(i)));
    pool.kill(1);
    const auto c = pool.columns();
    REQUIRE(c.x.size() == 4);
    CHECK(c.x[0] == 0.0f);
    CHECK(c.x[1] == 4.0f);  // the former last particle, with all its columns
    CHECK(c.vx[1] == 8.0f);
    CHECK(c.style[1] == 4);
    CHECK(c.x[2] == 2.0f);
    CHECK(c.x[3] == 3.0f);
    pool.kill(3);  // killing the last element is a plain pop
    CHECK(pool.size() == 3);
    CHECK_THROWS_AS(pool.kill(3), std::out_of_range);
}

TEST_CASE("high-water mark survives kills and resets with resetStats") {
    ParticlePool pool(10);
    for (int i = 0; i < 7; ++i) pool.spawn(tagged(1));
    for (int i = 0; i < 5; ++i) pool.kill(0);
    CHECK(pool.highWater() == 7);
    pool.spawn(tagged(1));
    pool.resetStats();
    CHECK(pool.highWater() == 3);
    CHECK(pool.dropped() == 0);
    pool.clear();
    CHECK(pool.empty());
    CHECK(pool.capacity() == 10);
}

TEST_CASE("random spawn/kill sequence matches a reference multiset") {
    // Model-based test: the pool must always hold exactly the particles a
    // simple std::map says it should, in any order.
    ParticlePool pool(64);
    std::map<float, int> model;
    Rng rng(2024);
    for (int step = 0; step < 20000; ++step) {
        if (pool.size() > 0 && rng.nextFloat() < 0.45f) {
            const auto i = static_cast<std::size_t>(rng.uniformInt(0, static_cast<std::uint32_t>(pool.size() - 1)));
            const float tag = pool.columns().x[i];
            pool.kill(i);
            if (--model[tag] == 0) model.erase(tag);
        } else {
            const float tag = static_cast<float>(rng.uniformInt(0, 30));
            if (pool.spawn(tagged(tag))) ++model[tag];
        }
        std::map<float, int> actual;
        const auto c = pool.columns();
        for (std::size_t i = 0; i < pool.size(); ++i) {
            REQUIRE(c.vx[i] == c.x[i] * 2);  // columns stay aligned
            ++actual[c.x[i]];
        }
        REQUIRE(actual == model);
    }
}
