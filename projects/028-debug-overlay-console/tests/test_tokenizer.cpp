#include "core/Tokenizer.hpp"

#include <catch2/catch_test_macros.hpp>

using dbg::Statement;
using dbg::tokenize;

TEST_CASE("bare words split on whitespace") {
    const auto r = tokenize("  set   sim_gravity\t120  ");
    REQUIRE_FALSE(r.error);
    REQUIRE(r.statements == std::vector<Statement>{{"set", "sim_gravity", "120"}});
}

TEST_CASE("semicolons separate statements and empty ones are dropped") {
    const auto r = tokenize("spawn 5;; reseed 3 ;");
    REQUIRE(r.statements == std::vector<Statement>{{"spawn", "5"}, {"reseed", "3"}});
}

TEST_CASE("quotes group words and keep ; and // literal") {
    const auto r = tokenize(R"(alias go "spawn 5; echo http://x" ; echo done)");
    REQUIRE(r.statements ==
            std::vector<Statement>{{"alias", "go", "spawn 5; echo http://x"}, {"echo", "done"}});
}

TEST_CASE("escapes inside quotes") {
    const auto r = tokenize(R"(echo "say \"hi\" \\o/")");
    REQUIRE(r.statements == std::vector<Statement>{{"echo", R"(say "hi" \o/)"}});
}

TEST_CASE("empty quotes produce an empty token") {
    const auto r = tokenize(R"(set name "")");
    REQUIRE(r.statements == std::vector<Statement>{{"set", "name", ""}});
}

TEST_CASE("// starts a comment outside quotes") {
    const auto r = tokenize("spawn 3 // add a few balls");
    REQUIRE(r.statements == std::vector<Statement>{{"spawn", "3"}});
    REQUIRE(tokenize("// only a comment").statements.empty());
}

TEST_CASE("unterminated quote is an error and runs nothing") {
    const auto r = tokenize(R"(spawn 1; echo "oops)");
    REQUIRE(r.error);
    REQUIRE(r.statements.empty());
}

TEST_CASE("quoteIfNeeded round-trips through tokenize") {
    for (const std::string s : {"plain", "two words", "", "semi;colon", R"(q"uote)", "a//b", R"(back\slash x)"}) {
        const auto r = tokenize("echo " + dbg::quoteIfNeeded(s));
        REQUIRE_FALSE(r.error);
        REQUIRE(r.statements.size() == 1);
        REQUIRE(r.statements[0].size() == 2);
        REQUIRE(r.statements[0][1] == s);
    }
    REQUIRE(dbg::quoteIfNeeded("plain") == "plain");
}
