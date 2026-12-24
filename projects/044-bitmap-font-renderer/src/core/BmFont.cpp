#include "core/BmFont.hpp"

#include <algorithm>
#include <charconv>
#include <cstdlib>
#include <optional>
#include <sstream>
#include <utility>

namespace bmf {

const Glyph* Font::find(char32_t codepoint) const {
    const auto it = glyphs.find(codepoint);
    return it == glyphs.end() ? nullptr : &it->second;
}

int Font::kerningFor(char32_t first, char32_t second) const {
    const auto it = kerning.find(kerningKey(first, second));
    return it == kerning.end() ? 0 : it->second;
}

void Font::addKerning(char32_t first, char32_t second, int amount) {
    kerning[kerningKey(first, second)] = amount;
}

BmFontParseError::BmFontParseError(int line, const std::string& message)
    : std::runtime_error("line " + std::to_string(line) + ": " + message), line_(line) {}

namespace {

// A single "tag key=value key="quoted value"" line, split into its parts.
struct Line {
    std::string_view tag;
    std::vector<std::pair<std::string_view, std::string_view>> fields;
};

bool isSpace(char c) { return c == ' ' || c == '\t' || c == '\r'; }

Line tokenize(std::string_view raw, int lineNo) {
    Line line;
    std::size_t i = 0;
    auto skipSpaces = [&] {
        while (i < raw.size() && isSpace(raw[i])) ++i;
    };

    skipSpaces();
    const std::size_t tagStart = i;
    while (i < raw.size() && !isSpace(raw[i])) ++i;
    line.tag = raw.substr(tagStart, i - tagStart);

    while (true) {
        skipSpaces();
        if (i >= raw.size()) break;
        const std::size_t keyStart = i;
        while (i < raw.size() && raw[i] != '=' && !isSpace(raw[i])) ++i;
        const std::string_view key = raw.substr(keyStart, i - keyStart);
        if (i >= raw.size() || raw[i] != '=') {
            throw BmFontParseError(lineNo, "expected '=' after '" + std::string(key) + "'");
        }
        ++i;  // '='

        std::string_view value;
        if (i < raw.size() && raw[i] == '"') {
            const std::size_t valueStart = ++i;
            while (i < raw.size() && raw[i] != '"') ++i;
            if (i >= raw.size()) {
                throw BmFontParseError(lineNo, "unterminated quoted value for '" + std::string(key) + "'");
            }
            value = raw.substr(valueStart, i - valueStart);
            ++i;  // closing quote
        } else {
            const std::size_t valueStart = i;
            while (i < raw.size() && !isSpace(raw[i])) ++i;
            value = raw.substr(valueStart, i - valueStart);
        }
        line.fields.emplace_back(key, value);
    }
    return line;
}

class FieldReader {
public:
    FieldReader(const Line& line, int lineNo) : line_(line), lineNo_(lineNo) {}

    std::optional<std::string_view> raw(std::string_view key) const {
        for (const auto& [k, v] : line_.fields) {
            if (k == key) return v;
        }
        return std::nullopt;
    }

    int integer(std::string_view key) const {
        const auto value = raw(key);
        if (!value) fail("missing required key '" + std::string(key) + "'");
        return parseInt(key, *value);
    }

    int integerOr(std::string_view key, int fallback) const {
        const auto value = raw(key);
        return value ? parseInt(key, *value) : fallback;
    }

    std::string text(std::string_view key) const {
        const auto value = raw(key);
        if (!value) fail("missing required key '" + std::string(key) + "'");
        return std::string(*value);
    }

    [[noreturn]] void fail(const std::string& message) const { throw BmFontParseError(lineNo_, message); }

private:
    int parseInt(std::string_view key, std::string_view value) const {
        int out = 0;
        const auto* end = value.data() + value.size();
        const auto [ptr, ec] = std::from_chars(value.data(), end, out);
        if (ec != std::errc() || ptr != end) {
            fail("'" + std::string(key) + "' is not an integer: '" + std::string(value) + "'");
        }
        return out;
    }

    const Line& line_;
    int lineNo_;
};

} // namespace

Font parseBmFont(std::string_view text) {
    Font font;
    bool haveCommon = false;
    int declaredPages = 0;
    std::optional<std::pair<int, int>> charsCount;    // (count, line)
    std::optional<std::pair<int, int>> kerningCount;  // (count, line)
    std::size_t kerningPairs = 0;

    int lineNo = 0;
    std::size_t pos = 0;
    while (pos <= text.size()) {
        const std::size_t nl = text.find('\n', pos);
        const std::string_view raw = text.substr(pos, nl == std::string_view::npos ? std::string_view::npos : nl - pos);
        pos = nl == std::string_view::npos ? text.size() + 1 : nl + 1;
        ++lineNo;

        const Line line = tokenize(raw, lineNo);
        if (line.tag.empty()) continue;
        const FieldReader f(line, lineNo);

        if (line.tag == "info") {
            font.face = f.raw("face").value_or("");
            font.size = std::abs(f.integerOr("size", 0));  // BMFont writes negative sizes for "match char height"
        } else if (line.tag == "common") {
            font.lineHeight = f.integer("lineHeight");
            font.base = f.integer("base");
            font.scaleW = f.integer("scaleW");
            font.scaleH = f.integer("scaleH");
            declaredPages = f.integer("pages");
            if (font.lineHeight <= 0) f.fail("lineHeight must be positive");
            if (font.base < 0 || font.base > font.lineHeight) f.fail("base must be within [0, lineHeight]");
            if (font.scaleW <= 0 || font.scaleH <= 0) f.fail("scaleW and scaleH must be positive");
            if (declaredPages <= 0) f.fail("a font needs at least one page");
            font.pages.assign(static_cast<std::size_t>(declaredPages), std::string());
            haveCommon = true;
        } else if (line.tag == "page") {
            if (!haveCommon) f.fail("'page' before 'common'");
            const int id = f.integer("id");
            if (id < 0 || id >= declaredPages) f.fail("page id " + std::to_string(id) + " out of range");
            font.pages[static_cast<std::size_t>(id)] = f.text("file");
        } else if (line.tag == "chars") {
            charsCount = std::pair{f.integer("count"), lineNo};
        } else if (line.tag == "char") {
            if (!haveCommon) f.fail("'char' before 'common'");
            Glyph g;
            const int id = f.integer("id");
            if (id < 0) f.fail("negative char id");
            g.id = static_cast<char32_t>(id);
            g.x = f.integer("x");
            g.y = f.integer("y");
            g.width = f.integer("width");
            g.height = f.integer("height");
            g.xoffset = f.integer("xoffset");
            g.yoffset = f.integer("yoffset");
            g.xadvance = f.integer("xadvance");
            g.page = f.integer("page");
            if (g.page < 0 || g.page >= declaredPages) f.fail("char " + std::to_string(id) + " uses a missing page");
            if (g.width < 0 || g.height < 0 || g.x < 0 || g.y < 0 || g.x + g.width > font.scaleW ||
                g.y + g.height > font.scaleH) {
                f.fail("char " + std::to_string(id) + " lies outside its atlas page");
            }
            if (!font.glyphs.emplace(g.id, g).second) f.fail("duplicate char id " + std::to_string(id));
        } else if (line.tag == "kernings") {
            kerningCount = std::pair{f.integer("count"), lineNo};
        } else if (line.tag == "kerning") {
            const int first = f.integer("first");
            const int second = f.integer("second");
            if (first < 0 || second < 0) f.fail("negative kerning char id");
            font.addKerning(static_cast<char32_t>(first), static_cast<char32_t>(second), f.integer("amount"));
            ++kerningPairs;
        }
        // Any other tag is a newer extension; skip it.
    }

    if (!haveCommon) throw BmFontParseError(lineNo, "missing 'common' line");
    for (std::size_t i = 0; i < font.pages.size(); ++i) {
        if (font.pages[i].empty()) throw BmFontParseError(lineNo, "page " + std::to_string(i) + " has no file");
    }
    if (charsCount && static_cast<std::size_t>(charsCount->first) != font.glyphs.size()) {
        throw BmFontParseError(charsCount->second, "chars count=" + std::to_string(charsCount->first) + " but " +
                                                       std::to_string(font.glyphs.size()) + " char lines");
    }
    if (kerningCount && static_cast<std::size_t>(kerningCount->first) != kerningPairs) {
        throw BmFontParseError(kerningCount->second, "kernings count=" + std::to_string(kerningCount->first) +
                                                         " but " + std::to_string(kerningPairs) + " kerning lines");
    }
    return font;
}

std::string serializeBmFont(const Font& font) {
    std::ostringstream out;
    out << "info face=\"" << font.face << "\" size=" << font.size
        << " bold=0 italic=0 charset=\"\" unicode=1 stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=1,1\n";
    out << "common lineHeight=" << font.lineHeight << " base=" << font.base << " scaleW=" << font.scaleW
        << " scaleH=" << font.scaleH << " pages=" << font.pages.size() << " packed=0\n";
    for (std::size_t i = 0; i < font.pages.size(); ++i) {
        out << "page id=" << i << " file=\"" << font.pages[i] << "\"\n";
    }

    std::vector<const Glyph*> glyphs;
    glyphs.reserve(font.glyphs.size());
    for (const auto& [id, g] : font.glyphs) glyphs.push_back(&g);
    std::sort(glyphs.begin(), glyphs.end(), [](const Glyph* a, const Glyph* b) { return a->id < b->id; });

    out << "chars count=" << glyphs.size() << '\n';
    for (const Glyph* g : glyphs) {
        out << "char id=" << static_cast<std::uint32_t>(g->id) << " x=" << g->x << " y=" << g->y
            << " width=" << g->width << " height=" << g->height << " xoffset=" << g->xoffset
            << " yoffset=" << g->yoffset << " xadvance=" << g->xadvance << " page=" << g->page << " chnl=15\n";
    }

    std::vector<std::pair<std::uint64_t, int>> pairs(font.kerning.begin(), font.kerning.end());
    std::sort(pairs.begin(), pairs.end());
    if (!pairs.empty()) {
        out << "kernings count=" << pairs.size() << '\n';
        for (const auto& [key, amount] : pairs) {
            out << "kerning first=" << (key >> 32) << " second=" << (key & 0xFFFFFFFFu) << " amount=" << amount
                << '\n';
        }
    }
    return out.str();
}

} // namespace bmf
