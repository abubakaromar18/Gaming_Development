#include "core/LineEditor.hpp"

#include <algorithm>
#include <stdexcept>

namespace dbg {

namespace {

bool isWordBreak(char c) { return c == ' ' || c == '\t' || c == ';'; }

} // namespace

std::string longestCommonPrefix(const std::vector<std::string>& words) {
    if (words.empty()) {
        return {};
    }
    std::string prefix = words.front();
    for (const auto& w : words) {
        const auto mismatch = std::mismatch(prefix.begin(), prefix.end(), w.begin(), w.end());
        prefix.erase(mismatch.first, prefix.end());
    }
    return prefix;
}

LineEditor::LineEditor(std::size_t historyCapacity) : historyCapacity_(historyCapacity) {
    if (historyCapacity_ == 0) {
        throw std::invalid_argument("history capacity must be > 0");
    }
}

void LineEditor::insert(std::string_view chars) {
    std::string printable;
    for (char c : chars) {
        if (c >= 0x20 && c <= 0x7E) {
            printable.push_back(c);
        }
    }
    text_.insert(cursor_, printable);
    cursor_ += printable.size();
}

void LineEditor::backspace() {
    if (cursor_ > 0) {
        text_.erase(--cursor_, 1);
    }
}

void LineEditor::deleteForward() {
    if (cursor_ < text_.size()) {
        text_.erase(cursor_, 1);
    }
}

void LineEditor::deleteWordBackward() {
    std::size_t start = cursor_;
    while (start > 0 && text_[start - 1] == ' ') --start;  // trailing spaces
    while (start > 0 && text_[start - 1] != ' ') --start;  // the word itself
    text_.erase(start, cursor_ - start);
    cursor_ = start;
}

void LineEditor::moveLeft() {
    if (cursor_ > 0) --cursor_;
}

void LineEditor::moveRight() {
    if (cursor_ < text_.size()) ++cursor_;
}

void LineEditor::clear() {
    text_.clear();
    cursor_ = 0;
    historyIndex_.reset();
}

void LineEditor::setText(std::string text) {
    text_ = std::move(text);
    cursor_ = text_.size();
}

std::string LineEditor::submit() {
    std::string line = std::move(text_);
    clear();
    draft_.clear();
    const bool blank = line.find_first_not_of(" \t") == std::string::npos;
    if (!blank && (history_.empty() || history_.back() != line)) {
        history_.push_back(line);
        if (history_.size() > historyCapacity_) {
            history_.pop_front();
        }
    }
    return line;
}

void LineEditor::historyPrev() {
    if (history_.empty()) {
        return;
    }
    if (!historyIndex_) {
        draft_ = text_;
        historyIndex_ = history_.size() - 1;
    } else if (*historyIndex_ > 0) {
        --*historyIndex_;
    }
    setText(history_[*historyIndex_]);
}

void LineEditor::historyNext() {
    if (!historyIndex_) {
        return;
    }
    if (*historyIndex_ + 1 < history_.size()) {
        ++*historyIndex_;
        setText(history_[*historyIndex_]);
    } else {
        historyIndex_.reset();
        setText(draft_);
    }
}

std::vector<std::string> LineEditor::complete(const CandidateProvider& provider) {
    std::size_t wordStart = cursor_;
    while (wordStart > 0 && !isWordBreak(text_[wordStart - 1])) {
        --wordStart;
    }
    const std::string word = text_.substr(wordStart, cursor_ - wordStart);
    std::vector<std::string> matches = provider(word);
    if (matches.empty()) {
        return {};
    }

    std::string replacement = matches.size() == 1 ? matches.front() + ' ' : longestCommonPrefix(matches);
    // Completion never shortens what was typed (candidates are lower-case,
    // the typed word may not be; the prefix match is case-insensitive).
    if (replacement.size() < word.size()) {
        replacement = word;
    }
    text_.replace(wordStart, cursor_ - wordStart, replacement);
    cursor_ = wordStart + replacement.size();
    historyIndex_.reset();

    if (matches.size() == 1) {
        return {};
    }
    return matches;
}

} // namespace dbg
