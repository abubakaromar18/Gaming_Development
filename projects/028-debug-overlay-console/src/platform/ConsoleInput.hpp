#pragma once

#include "core/Console.hpp"
#include "core/LineEditor.hpp"

#include <cstddef>

// Platform side of the console: reads raylib keyboard state, drives the pure
// LineEditor and Console, and owns presentation-only state (the slide-down
// animation and how far the log is scrolled back).
class ConsoleInput {
public:
    explicit ConsoleInput(dbg::Console& console) : console_(console) {}

    // Call once per frame before the game update. While the console is open
    // it swallows keyboard input so typing doesn't also drive the game.
    void update(float dt);

    bool isOpen() const { return open_; }
    float openness() const { return openness_; } // 0 hidden .. 1 fully open
    const dbg::LineEditor& editor() const { return editor_; }
    std::size_t scrollBack() const { return scrollBack_; }

private:
    void handleEditingKeys();
    void submitLine();
    void scroll(long lines);

    dbg::Console& console_;
    dbg::LineEditor editor_;
    bool open_ = false;
    float openness_ = 0.0f;
    std::size_t scrollBack_ = 0; // lines scrolled up from the newest
};
