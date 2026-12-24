#include "core/RichText.hpp"

#include <charconv>
#include <optional>

#include "core/Utf8.hpp"

namespace bmf {

namespace {

constexpr float kMinScale = 0.25f;
constexpr float kMaxScale = 8.0f;
constexpr float kMaxPause = 10.0f;

std::optional<float> parseFloat(std::string_view text) {
    float value = 0.0f;
    const auto* end = text.data() + text.size();
    const auto [ptr, ec] = std::from_chars(text.data(), end, value);
    if (ec != std::errc() || ptr != end) return std::nullopt;
    return value;
}

std::optional<std::uint8_t> effectFor(std::string_view name) {
    if (name == "wave") return kEffectWave;
    if (name == "shake") return kEffectShake;
    if (name == "rainbow") return kEffectRainbow;
    return std::nullopt;
}

bool isStyleTag(std::string_view name) { return name == "color" || name == "scale" || effectFor(name).has_value(); }

struct OpenTag {
    std::string name;
    TextStyle saved;  // style to restore when this tag closes
    std::size_t offset;
};

class Parser {
public:
    Parser(std::string_view markup, const TextStyle& base)
        : markup_(markup), chars_(decodeUtf8(markup)), style_(base) {}

    RichText run() {
        std::size_t i = 0;
        while (i < chars_.size()) {
            if (chars_[i].codepoint != U'[') {
                emit(chars_[i]);
                ++i;
                continue;
            }
            if (i + 1 < chars_.size() && chars_[i + 1].codepoint == U'[') {
                emit({U'[', chars_[i].offset});
                i += 2;
                continue;
            }
            i = tag(i);
        }
        for (const OpenTag& open : stack_) {
            report(open.offset, "unclosed [" + open.name + "]");
        }
        out_.trailingPause = pendingPause_;
        return std::move(out_);
    }

private:
    // Handles the tag starting at chars_[start] == '['; returns the index after it.
    std::size_t tag(std::size_t start) {
        std::size_t close = start + 1;
        while (close < chars_.size() && chars_[close].codepoint != U']' && chars_[close].codepoint != U'[') ++close;
        if (close >= chars_.size() || chars_[close].codepoint != U']') {
            report(chars_[start].offset, "'[' without a closing ']' (write '[[' for a literal bracket)");
            emit(chars_[start]);
            return start + 1;
        }

        const std::size_t bodyBegin = chars_[start].offset + 1;
        const std::string_view body = markup_.substr(bodyBegin, chars_[close].offset - bodyBegin);
        const std::size_t offset = chars_[start].offset;

        if (!body.empty() && body.front() == '/') {
            closeTag(body.substr(1), offset);
            return close + 1;
        }

        const std::size_t eq = body.find('=');
        const std::string_view name = body.substr(0, eq);
        const std::string_view arg = eq == std::string_view::npos ? std::string_view{} : body.substr(eq + 1);

        if (name == "pause") {
            const auto seconds = parseFloat(arg);
            if (!seconds || *seconds < 0.0f || *seconds > kMaxPause) {
                report(offset, "[pause] needs seconds in [0, 10], got '" + std::string(arg) + "'");
            } else {
                pendingPause_ += *seconds;
            }
            return close + 1;
        }
        if (!isStyleTag(name)) {
            report(offset, "unknown tag [" + std::string(body) + "], shown as text");
            for (std::size_t k = start; k <= close; ++k) emit(chars_[k]);
            return close + 1;
        }

        // A style tag with a bad argument still opens (with the style unchanged),
        // so its closing tag pairs up and no second diagnostic cascades from it.
        stack_.push_back({std::string(name), style_, offset});
        if (name == "color") {
            if (const auto color = parseColor(arg)) {
                style_.color = *color;
            } else {
                report(offset, "bad color '" + std::string(arg) + "'");
            }
        } else if (name == "scale") {
            const auto scale = parseFloat(arg);
            if (scale && *scale >= kMinScale && *scale <= kMaxScale) {
                style_.scale = *scale;
            } else {
                report(offset, "[scale] needs a number in [0.25, 8], got '" + std::string(arg) + "'");
            }
        } else {
            if (!arg.empty()) report(offset, "[" + std::string(name) + "] takes no argument");
            style_.effects = static_cast<std::uint8_t>(style_.effects | *effectFor(name));
        }
        return close + 1;
    }

    void closeTag(std::string_view name, std::size_t offset) {
        for (std::size_t k = stack_.size(); k-- > 0;) {
            if (stack_[k].name != name) continue;
            for (std::size_t inner = stack_.size(); inner-- > k + 1;) {
                report(stack_[inner].offset, "[" + stack_[inner].name + "] implicitly closed by [/" +
                                                 std::string(name) + "]");
            }
            style_ = stack_[k].saved;
            stack_.resize(k);
            return;
        }
        report(offset, "[/" + std::string(name) + "] has no matching open tag");
    }

    void emit(const DecodedChar& c) {
        out_.chars.push_back({c.codepoint, style_, pendingPause_, c.offset});
        pendingPause_ = 0.0f;
    }

    void report(std::size_t offset, std::string message) { out_.diagnostics.push_back({offset, std::move(message)}); }

    std::string_view markup_;
    std::vector<DecodedChar> chars_;
    TextStyle style_;
    std::vector<OpenTag> stack_;
    float pendingPause_ = 0.0f;
    RichText out_;
};

} // namespace

RichText parseRichText(std::string_view markup, const TextStyle& baseStyle) {
    return Parser(markup, baseStyle).run();
}

std::vector<StyledChar> plainText(std::string_view utf8, const TextStyle& style) {
    std::vector<StyledChar> out;
    for (const DecodedChar& c : decodeUtf8(utf8)) out.push_back({c.codepoint, style, 0.0f, c.offset});
    return out;
}

} // namespace bmf
