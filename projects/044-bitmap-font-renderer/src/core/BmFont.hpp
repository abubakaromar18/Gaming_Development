#pragma once

#include <cstdint>
#include <stdexcept>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace bmf {

// One glyph in AngelCode BMFont terms. (x, y, width, height) is the source
// rectangle in atlas page `page`. The offsets place that rectangle relative to
// the pen position and the top of the line; xadvance moves the pen.
struct Glyph {
    char32_t id = 0;
    int x = 0;
    int y = 0;
    int width = 0;
    int height = 0;
    int xoffset = 0;
    int yoffset = 0;
    int xadvance = 0;
    int page = 0;

    friend bool operator==(const Glyph&, const Glyph&) = default;
};

// A loaded font: metrics, page file names, glyphs and kerning pairs. Pixels are
// not part of it. The platform layer maps page file names to textures, so the
// core never touches the file system or the GPU.
struct Font {
    std::string face;
    int size = 0;
    int lineHeight = 0;  // distance between baselines of consecutive lines
    int base = 0;        // distance from the top of a line to its baseline
    int scaleW = 0;      // atlas page width
    int scaleH = 0;      // atlas page height
    std::vector<std::string> pages;
    std::unordered_map<char32_t, Glyph> glyphs;
    std::unordered_map<std::uint64_t, int> kerning;

    const Glyph* find(char32_t codepoint) const;

    // Extra horizontal adjustment between `first` and `second`, usually negative.
    int kerningFor(char32_t first, char32_t second) const;

    void addKerning(char32_t first, char32_t second, int amount);

    static std::uint64_t kerningKey(char32_t first, char32_t second) {
        return (static_cast<std::uint64_t>(first) << 32) | static_cast<std::uint64_t>(second);
    }
};

// Thrown for malformed input. `line()` is 1-based so it matches an editor.
class BmFontParseError : public std::runtime_error {
public:
    BmFontParseError(int line, const std::string& message);
    int line() const { return line_; }

private:
    int line_;
};

// Parses the BMFont *text* format (.fnt written with "Text" output). Unknown
// tags and keys are ignored so files from newer tools still load; structural
// problems (missing `common`, a glyph outside its page, a bad number, a page id
// out of range, a count mismatch) throw BmFontParseError.
Font parseBmFont(std::string_view text);

// Writes the text format. Glyphs and kerning pairs are sorted so the output is
// byte-for-byte deterministic and diff-friendly.
std::string serializeBmFont(const Font& font);

} // namespace bmf
