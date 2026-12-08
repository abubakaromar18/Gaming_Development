#include "core/LineEditor.hpp"

#include <catch2/catch_test_macros.hpp>

using dbg::LineEditor;

namespace {

LineEditor::CandidateProvider fromList(std::vector<std::string> words) {
    return [words = std::move(words)](std::string_view prefix) {
        std::vector<std::string> out;
        for (const auto& w : words) {
            if (w.starts_with(prefix)) out.push_back(w);
        }
        return out;
    };
}

} // namespace

TEST_CASE("typing inserts at the cursor") {
    LineEditor e;
    e.insert("helo");
    e.moveLeft();
    e.insert("l");
    REQUIRE(e.text() == "hello");
    REQUIRE(e.cursor() == 4);
    e.moveHome();
    e.insert(">");
    REQUIRE(e.text() == ">hello");
}

TEST_CASE("non-printable bytes are dropped") {
    LineEditor e;
    e.insert("a\tb\x01\nc");
    REQUIRE(e.text() == "abc");
}

TEST_CASE("backspace and delete respect the buffer edges") {
    LineEditor e;
    e.backspace();
    e.deleteForward();
    e.insert("abc");
    e.backspace();
    REQUIRE(e.text() == "ab");
    e.moveHome();
    e.deleteForward();
    REQUIRE(e.text() == "b");
    e.moveLeft(); // already at 0
    REQUIRE(e.cursor() == 0);
}

TEST_CASE("ctrl+backspace deletes the previous word") {
    LineEditor e;
    e.insert("set sim_gravity   ");
    e.deleteWordBackward();
    REQUIRE(e.text() == "set ");
    e.deleteWordBackward();
    REQUIRE(e.text().empty());
}

TEST_CASE("submit returns the line and records history without repeats") {
    LineEditor e;
    e.insert("spawn 5");
    REQUIRE(e.submit() == "spawn 5");
    REQUIRE(e.text().empty());
    e.insert("spawn 5");
    e.submit();
    e.insert("   ");
    e.submit();
    REQUIRE(e.history().size() == 1);
}

TEST_CASE("history browsing restores the unsent draft") {
    LineEditor e;
    for (const char* line : {"one", "two", "three"}) {
        e.insert(line);
        e.submit();
    }
    e.insert("draft");
    e.historyPrev();
    REQUIRE(e.text() == "three");
    e.historyPrev();
    e.historyPrev();
    e.historyPrev(); // clamps at the oldest
    REQUIRE(e.text() == "one");
    e.historyNext();
    REQUIRE(e.text() == "two");
    e.historyNext();
    e.historyNext();
    REQUIRE(e.text() == "draft");
    REQUIRE(e.cursor() == 5);
}

TEST_CASE("history is bounded") {
    LineEditor e(3);
    for (int i = 0; i < 5; ++i) {
        e.insert(std::to_string(i));
        e.submit();
    }
    REQUIRE(e.history() == std::deque<std::string>{"2", "3", "4"});
}

TEST_CASE("a unique completion is filled in with a trailing space") {
    LineEditor e;
    e.insert("sim_gr");
    REQUIRE(e.complete(fromList({"sim_gravity", "sim_paused"})).empty());
    REQUIRE(e.text() == "sim_gravity ");
}

TEST_CASE("ambiguous completion extends to the common prefix and lists matches") {
    LineEditor e;
    e.insert("c");
    const auto matches = e.complete(fromList({"cvarlist", "cmdlist", "clear"}));
    REQUIRE(matches.size() == 3);
    REQUIRE(e.text() == "c");
    e.insert("v");
    e.complete(fromList({"cvar_a", "cvar_b"}));
    REQUIRE(e.text() == "cvar_");
}

TEST_CASE("completion works on the word under the cursor, after ; and spaces") {
    LineEditor e;
    e.insert("echo hi; sim_p");
    e.complete(fromList({"sim_paused"}));
    REQUIRE(e.text() == "echo hi; sim_paused ");

    LineEditor f;
    f.insert("toggle r_h 1");
    for (int i = 0; i < 2; ++i) f.moveLeft();
    f.complete(fromList({"r_hud"}));
    REQUIRE(f.text() == "toggle r_hud  1");
}

TEST_CASE("no match leaves the line untouched") {
    LineEditor e;
    e.insert("zzz");
    REQUIRE(e.complete(fromList({"abc"})).empty());
    REQUIRE(e.text() == "zzz");
}

TEST_CASE("longestCommonPrefix") {
    REQUIRE(dbg::longestCommonPrefix({}).empty());
    REQUIRE(dbg::longestCommonPrefix({"r_hud", "r_graph"}) == "r_");
    REQUIRE(dbg::longestCommonPrefix({"same", "same"}) == "same");
}
