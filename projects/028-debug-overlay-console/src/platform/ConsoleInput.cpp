#include "platform/ConsoleInput.hpp"

#include <raylib.h>

#include <algorithm>
#include <string>

namespace {

constexpr float kSlideSpeed = 6.0f; // full open/close in about 1/6 s
constexpr long kPageLines = 8;

// Held keys auto-repeat (raylib 5.0+), so holding Backspace deletes a run.
bool pressedOrRepeat(int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); }

bool ctrlDown() { return IsKeyDown(KEY_LEFT_CONTROL) || IsKeyDown(KEY_RIGHT_CONTROL); }

} // namespace

void ConsoleInput::update(float dt) {
    if (IsKeyPressed(KEY_GRAVE) || (open_ && IsKeyPressed(KEY_ESCAPE))) {
        open_ = !open_;
    }
    const float target = open_ ? 1.0f : 0.0f;
    const float stepAmount = kSlideSpeed * dt;
    openness_ = openness_ < target ? std::min(target, openness_ + stepAmount)
                                   : std::max(target, openness_ - stepAmount);

    if (!open_) {
        // Drain typed characters so they don't appear when the console opens.
        while (GetCharPressed() != 0) {
        }
        return;
    }

    for (int codepoint = GetCharPressed(); codepoint != 0; codepoint = GetCharPressed()) {
        // The toggle key also produces a character; never type it.
        if (codepoint == '`' || codepoint == '~' || codepoint > 0x7E) {
            continue;
        }
        editor_.insert(std::string(1, static_cast<char>(codepoint)));
    }
    handleEditingKeys();
}

void ConsoleInput::handleEditingKeys() {
    if (IsKeyPressed(KEY_ENTER) || IsKeyPressed(KEY_KP_ENTER)) {
        submitLine();
        return;
    }
    if (IsKeyPressed(KEY_TAB)) {
        const auto matches = editor_.complete(
            [this](std::string_view prefix) { return console_.completionCandidates(prefix); });
        if (!matches.empty()) {
            std::string list;
            for (const auto& m : matches) list += m + "  ";
            console_.print(list);
            scrollBack_ = 0;
        }
    }
    if (pressedOrRepeat(KEY_BACKSPACE)) {
        ctrlDown() ? editor_.deleteWordBackward() : editor_.backspace();
    }
    if (pressedOrRepeat(KEY_DELETE)) editor_.deleteForward();
    if (pressedOrRepeat(KEY_LEFT)) editor_.moveLeft();
    if (pressedOrRepeat(KEY_RIGHT)) editor_.moveRight();
    if (IsKeyPressed(KEY_HOME)) editor_.moveHome();
    if (IsKeyPressed(KEY_END)) editor_.moveEnd();
    if (pressedOrRepeat(KEY_UP)) editor_.historyPrev();
    if (pressedOrRepeat(KEY_DOWN)) editor_.historyNext();
    if (pressedOrRepeat(KEY_PAGE_UP)) scroll(kPageLines);
    if (pressedOrRepeat(KEY_PAGE_DOWN)) scroll(-kPageLines);
    if (ctrlDown() && IsKeyPressed(KEY_L)) console_.clearLog();

    const float wheel = GetMouseWheelMove();
    if (wheel != 0.0f) scroll(wheel > 0.0f ? 3 : -3);
}

void ConsoleInput::submitLine() {
    const std::string line = editor_.submit();
    scrollBack_ = 0;
    console_.submit(line);
}

void ConsoleInput::scroll(long lines) {
    const long maxBack = static_cast<long>(console_.lines().size());
    const long next = std::clamp(static_cast<long>(scrollBack_) + lines, 0L, maxBack);
    scrollBack_ = static_cast<std::size_t>(next);
}
