#include "core/CVar.hpp"

#include <catch2/catch_test_macros.hpp>

#include <stdexcept>

using namespace dbg;

namespace {

CVarRegistry makeRegistry() {
    CVarRegistry r;
    r.add({.name = "god", .description = "invulnerable", .defaultValue = false, .flags = CVarFlag::Cheat});
    r.add({.name = "fov", .description = "field of view", .defaultValue = 90, .min = 60.0, .max = 120.0,
           .flags = CVarFlag::Archive});
    r.add({.name = "sens", .description = "mouse sensitivity", .defaultValue = 1.5f, .min = 0.1,
           .flags = CVarFlag::Archive});
    r.add({.name = "name", .description = "player name", .defaultValue = std::string("player"),
           .flags = CVarFlag::Archive});
    r.add({.name = "version", .description = "build", .defaultValue = std::string("1.0"),
           .flags = CVarFlag::ReadOnly});
    return r;
}

} // namespace

TEST_CASE("defaults are readable through typed accessors") {
    auto r = makeRegistry();
    REQUIRE(r.find("fov")->asInt() == 90);
    REQUIRE(r.find("sens")->asFloat() == 1.5f);
    REQUIRE(r.find("name")->asString() == "player");
    REQUIRE_FALSE(r.find("god")->asBool());
    REQUIRE_THROWS_AS(r.find("fov")->asFloat(), std::bad_variant_access);
}

TEST_CASE("names are case-insensitive") {
    auto r = makeRegistry();
    REQUIRE(r.find("FOV") == r.find("fov"));
    REQUIRE(r.set("Fov", "100").status == SetStatus::Ok);
    REQUIRE(r.find("fov")->asInt() == 100);
}

TEST_CASE("registration rejects bad names, duplicates, and misplaced ranges") {
    CVarRegistry r;
    r.add({.name = "a", .defaultValue = 1});
    REQUIRE_THROWS_AS(r.add({.name = "A", .defaultValue = 2}), std::invalid_argument);
    REQUIRE_THROWS_AS(r.add({.name = "has space", .defaultValue = 1}), std::invalid_argument);
    REQUIRE_THROWS_AS(r.add({.name = "", .defaultValue = 1}), std::invalid_argument);
    REQUIRE_THROWS_AS(r.add({.name = "s", .defaultValue = std::string("x"), .min = 0.0}),
                      std::invalid_argument);
    REQUIRE_THROWS_AS(r.add({.name = "m", .defaultValue = 1, .min = 5.0, .max = 1.0}),
                      std::invalid_argument);
}

TEST_CASE("values are parsed according to type") {
    auto r = makeRegistry();
    r.setCheatsEnabled(true);
    for (const char* yes : {"1", "true", "ON", "yes"}) {
        r.set("god", "0");
        REQUIRE(r.set("god", yes).accepted());
        REQUIRE(r.find("god")->asBool());
    }
    REQUIRE(r.set("sens", "+2.25").status == SetStatus::Ok);
    REQUIRE(r.find("sens")->asFloat() == 2.25f);
    REQUIRE(r.set("name", "Mr Frag").status == SetStatus::Ok);
    REQUIRE(r.find("name")->asString() == "Mr Frag");
}

TEST_CASE("malformed input is rejected and the value is kept") {
    auto r = makeRegistry();
    r.setCheatsEnabled(true);
    REQUIRE(r.set("fov", "90.5").status == SetStatus::ParseError);
    REQUIRE(r.set("fov", "abc").status == SetStatus::ParseError);
    REQUIRE(r.set("fov", "").status == SetStatus::ParseError);
    REQUIRE(r.set("sens", "nan").status == SetStatus::ParseError);
    REQUIRE(r.set("sens", "inf").status == SetStatus::ParseError);
    REQUIRE(r.set("god", "maybe").status == SetStatus::ParseError);
    REQUIRE(r.find("fov")->asInt() == 90);
    REQUIRE(r.find("sens")->asFloat() == 1.5f);
}

TEST_CASE("numeric values are clamped into range") {
    auto r = makeRegistry();
    const auto hi = r.set("fov", "500");
    REQUIRE(hi.status == SetStatus::Clamped);
    REQUIRE(hi.accepted());
    REQUIRE(r.find("fov")->asInt() == 120);
    REQUIRE(r.set("sens", "-3").status == SetStatus::Clamped);
    REQUIRE(r.find("sens")->asFloat() == 0.1f);
}

TEST_CASE("read-only cvars reject the console but not code") {
    auto r = makeRegistry();
    REQUIRE(r.set("version", "2.0").status == SetStatus::ReadOnly);
    REQUIRE(r.set("version", "2.0", SetSource::Code).status == SetStatus::Ok);
    REQUIRE(r.find("version")->asString() == "2.0");
}

TEST_CASE("cheat cvars need cheats and snap back when cheats are disabled") {
    auto r = makeRegistry();
    REQUIRE(r.set("god", "1").status == SetStatus::CheatProtected);
    r.setCheatsEnabled(true);
    REQUIRE(r.set("god", "1").status == SetStatus::Ok);
    r.setCheatsEnabled(false);
    REQUIRE_FALSE(r.find("god")->asBool());
}

TEST_CASE("listeners fire only on real changes") {
    auto r = makeRegistry();
    int calls = 0;
    int seen = 0;
    r.onChange("fov", [&](const CVar& v) {
        ++calls;
        seen = v.asInt();
    });
    r.set("fov", "100");
    REQUIRE(calls == 1);
    REQUIRE(seen == 100);
    REQUIRE(r.set("fov", "100").status == SetStatus::Unchanged);
    REQUIRE(calls == 1);
    r.set("fov", "nope");
    REQUIRE(calls == 1);
    r.reset("fov");
    REQUIRE(calls == 2);
    REQUIRE(seen == 90);
    REQUIRE_THROWS_AS(r.onChange("missing", [](const CVar&) {}), std::invalid_argument);
}

TEST_CASE("unknown cvars report Unknown") {
    auto r = makeRegistry();
    REQUIRE(r.set("nope", "1").status == SetStatus::Unknown);
    REQUIRE(r.reset("nope").status == SetStatus::Unknown);
}

TEST_CASE("prefix lookup is sorted") {
    CVarRegistry r;
    r.add({.name = "r_hud", .defaultValue = true});
    r.add({.name = "r_graph", .defaultValue = true});
    r.add({.name = "sim_x", .defaultValue = 1});
    REQUIRE(r.namesWithPrefix("R_") == std::vector<std::string>{"r_graph", "r_hud"});
    REQUIRE(r.namesWithPrefix("").size() == 3);
    REQUIRE(r.namesWithPrefix("zzz").empty());
}

TEST_CASE("only modified archive cvars are serialized, quoted when needed") {
    auto r = makeRegistry();
    REQUIRE(r.serializeArchived().empty());
    r.set("fov", "110");
    r.set("name", "Mr Frag");
    r.set("version", "9", SetSource::Code); // not archived
    REQUIRE(r.serializeArchived() == "set fov 110\nset name \"Mr Frag\"\n");
    r.resetAll();
    REQUIRE(r.serializeArchived().empty());
}

TEST_CASE("toString uses a short round-trippable form") {
    auto r = makeRegistry();
    r.set("sens", "0.25");
    REQUIRE(r.find("sens")->toString() == "0.25");
    REQUIRE(r.find("god")->toString() == "0");
    REQUIRE(r.find("fov")->defaultToString() == "90");
}
