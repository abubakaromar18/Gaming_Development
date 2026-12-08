#include "core/Builtins.hpp"
#include "core/Console.hpp"

#include <catch2/catch_test_macros.hpp>

#include <stdexcept>

using namespace dbg;

namespace {

struct Fixture {
    CVarRegistry cvars;
    Console console{cvars, 64};

    Fixture() {
        registerBuiltins(console);
        cvars.add({.name = "fov", .description = "field of view", .defaultValue = 90, .min = 60.0,
                   .max = 120.0, .flags = CVarFlag::Archive});
        cvars.add({.name = "god", .description = "invulnerable", .defaultValue = false,
                   .flags = CVarFlag::Cheat});
        cvars.add({.name = "name", .defaultValue = std::string("player"), .flags = CVarFlag::Archive});
    }

    const LogLine& last() const { return console.lines().back(); }
    bool lastIsError() const { return last().severity == Severity::Error; }
};

} // namespace

TEST_CASE("typing a cvar name prints it; name + value sets it") {
    Fixture f;
    f.console.submit("fov");
    REQUIRE(f.last().text.find("fov = \"90\"") != std::string::npos);
    f.console.submit("fov 100");
    REQUIRE(f.cvars.find("fov")->asInt() == 100);
    REQUIRE_FALSE(f.lastIsError());
}

TEST_CASE("submit echoes the line; execute does not") {
    Fixture f;
    f.console.submit("echo hi");
    REQUIRE(f.console.lines().size() == 2);
    REQUIRE(f.console.lines()[0].severity == Severity::Echo);
    REQUIRE(f.console.lines()[0].text == "> echo hi");
    f.console.clearLog();
    f.console.execute("echo hi");
    REQUIRE(f.console.lines().size() == 1);
}

TEST_CASE("multiple statements run in order") {
    Fixture f;
    f.console.execute("set fov 70; echo a; set fov 80");
    REQUIRE(f.cvars.find("fov")->asInt() == 80);
}

TEST_CASE("unknown commands and bad arg counts are errors") {
    Fixture f;
    f.console.execute("frobnicate");
    REQUIRE(f.lastIsError());
    f.console.execute("set fov");
    REQUIRE(f.lastIsError());
    REQUIRE(f.last().text == "usage: set <cvar> <value>");
    f.console.execute("fov 1 2");
    REQUIRE(f.lastIsError());
}

TEST_CASE("cheat protection goes through sv_cheats") {
    Fixture f;
    f.console.execute("god 1");
    REQUIRE(f.lastIsError());
    REQUIRE_FALSE(f.cvars.find("god")->asBool());
    f.console.execute("sv_cheats 1; god 1");
    REQUIRE(f.cvars.find("god")->asBool());
    f.console.execute("sv_cheats 0");
    REQUIRE_FALSE(f.cvars.find("god")->asBool());
}

TEST_CASE("toggle flips bools and refuses other types") {
    Fixture f;
    f.console.execute("sv_cheats 1; toggle god");
    REQUIRE(f.cvars.find("god")->asBool());
    f.console.execute("toggle god");
    REQUIRE_FALSE(f.cvars.find("god")->asBool());
    f.console.execute("toggle fov");
    REQUIRE(f.lastIsError());
}

TEST_CASE("reset restores one or all cvars") {
    Fixture f;
    f.console.execute("fov 110; name bob");
    f.console.execute("reset fov");
    REQUIRE(f.cvars.find("fov")->asInt() == 90);
    REQUIRE(f.cvars.find("name")->asString() == "bob");
    f.console.execute("reset *");
    REQUIRE(f.cvars.find("name")->asString() == "player");
}

TEST_CASE("aliases expand to command lines") {
    Fixture f;
    f.console.execute(R"(alias wide "fov 120; echo wide")");
    f.console.execute("wide");
    REQUIRE(f.cvars.find("fov")->asInt() == 120);
    REQUIRE(f.last().text == "wide");
    f.console.execute("unalias wide; wide");
    REQUIRE(f.lastIsError());
}

TEST_CASE("recursive aliases stop at the depth limit") {
    Fixture f;
    f.console.execute(R"(alias loop "loop")");
    f.console.execute("loop");
    REQUIRE(f.lastIsError());
    REQUIRE(f.last().text.find("deeper than") != std::string::npos);
}

TEST_CASE("an alias may not shadow a command or cvar") {
    Fixture f;
    f.console.execute(R"(alias fov "echo no")");
    REQUIRE(f.lastIsError());
    REQUIRE_THROWS_AS(f.console.setAlias("echo", "x"), std::invalid_argument);
}

TEST_CASE("commands are validated at registration") {
    Fixture f;
    auto noop = [](Console&, std::span<const std::string>) {};
    REQUIRE_THROWS_AS(f.console.registerCommand({.name = "echo", .handler = noop}), std::invalid_argument);
    REQUIRE_THROWS_AS(f.console.registerCommand({.name = "fov", .handler = noop}), std::invalid_argument);
    REQUIRE_THROWS_AS(f.console.registerCommand({.name = "x"}), std::invalid_argument);
    REQUIRE_THROWS_AS(f.console.registerCommand({.name = "y", .minArgs = 2, .maxArgs = 1, .handler = noop}),
                      std::invalid_argument);
}

TEST_CASE("handlers receive argv with the command name first") {
    Fixture f;
    std::vector<std::string> got;
    f.console.registerCommand({.name = "Capture",
                               .minArgs = 0,
                               .maxArgs = kUnlimitedArgs,
                               .handler = [&](Console&, std::span<const std::string> a) {
                                   got.assign(a.begin(), a.end());
                               }});
    f.console.execute(R"(CAPTURE one "two three")");
    REQUIRE(got == std::vector<std::string>{"CAPTURE", "one", "two three"});
}

TEST_CASE("parse errors are reported") {
    Fixture f;
    f.console.execute(R"(echo "open)");
    REQUIRE(f.lastIsError());
}

TEST_CASE("the log is bounded and drops the oldest lines") {
    Fixture f;
    for (int i = 0; i < 100; ++i) {
        f.console.print(std::to_string(i));
    }
    REQUIRE(f.console.lines().size() == f.console.logCapacity());
    REQUIRE(f.console.lines().front().text == "36");
    REQUIRE(f.console.lines().back().text == "99");
}

TEST_CASE("completion candidates merge commands, cvars and aliases") {
    Fixture f;
    f.console.setAlias("gogo", "echo go");
    REQUIRE(f.console.completionCandidates("g") == std::vector<std::string>{"get", "god", "gogo"});
    REQUIRE(f.console.completionCandidates("C") == std::vector<std::string>{"clear", "cmdlist", "cvarlist"});
}

TEST_CASE("an archived config round-trips through executeScript") {
    Fixture f;
    f.console.execute(R"(fov 105; name "Mr Frag")");
    const std::string config = f.cvars.serializeArchived();

    Fixture g;
    g.console.executeScript("// autoexec\r\n" + config + "\n");
    REQUIRE(g.cvars.find("fov")->asInt() == 105);
    REQUIRE(g.cvars.find("name")->asString() == "Mr Frag");
    for (const auto& line : g.console.lines()) {
        REQUIRE(line.severity != Severity::Error);
    }
}

TEST_CASE("help describes commands and cvars") {
    Fixture f;
    f.console.execute("help fov");
    REQUIRE(f.last().text.find("range [60, 120]") != std::string::npos);
    f.console.execute("help set");
    REQUIRE(f.last().text.starts_with("set <cvar> <value>"));
    f.console.execute("help nothing");
    REQUIRE(f.lastIsError());
}
