#pragma once

#include <cstddef>
#include <deque>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace dbg {

// The console's input line: a text buffer with a cursor, command history,
// and tab completion. Pure editing logic; the platform layer maps keys to
// these calls. Text is treated as bytes (ASCII), which is what a debug
// console needs.
class LineEditor {
public:
    using CandidateProvider = std::function<std::vector<std::string>(std::string_view prefix)>;

    explicit LineEditor(std::size_t historyCapacity = 64);

    const std::string& text() const { return text_; }
    std::size_t cursor() const { return cursor_; }

    // Inserts printable ASCII at the cursor; other bytes are dropped.
    void insert(std::string_view chars);
    void backspace();
    void deleteForward();
    void deleteWordBackward(); // Ctrl+Backspace
    void moveLeft();
    void moveRight();
    void moveHome() { cursor_ = 0; }
    void moveEnd() { cursor_ = text_.size(); }
    void clear();

    // Returns the line and clears the buffer. Non-blank lines are recorded in
    // history unless they repeat the most recent entry.
    std::string submit();

    // Shell-style history browsing. The unsent draft is kept and restored
    // when the user browses back past the newest entry.
    void historyPrev();
    void historyNext();
    const std::deque<std::string>& history() const { return history_; }

    // Completes the word under the cursor (the argv[0] of the statement being
    // typed after the last ';'). One match: replaced and followed by a space.
    // Several: extended to their longest common prefix and returned so the
    // caller can list them. None: unchanged, returns empty.
    std::vector<std::string> complete(const CandidateProvider& provider);

private:
    void setText(std::string text);

    std::string text_;
    std::size_t cursor_ = 0;
    std::deque<std::string> history_;
    std::size_t historyCapacity_;
    std::optional<std::size_t> historyIndex_; // nullopt = editing the draft
    std::string draft_;
};

std::string longestCommonPrefix(const std::vector<std::string>& words);

} // namespace dbg
