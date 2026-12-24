#include "core/PixelFont.hpp"

#include <algorithm>
#include <array>
#include <limits>
#include <optional>
#include <stdexcept>

namespace bmf {

namespace {

// clang-format off
const std::vector<PixelGlyphDef> kGlyphs = {
    {U'!', {"#", "#", "#", "#", "#", ".", "#"}},
    {U'"', {"#.#", "#.#", "...", "...", "...", "...", "..."}},
    {U'#', {".#.#.", "#####", ".#.#.", ".#.#.", "#####", ".#.#.", "....."}},
    {U'$', {"..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."}},
    {U'%', {"##...", "##..#", "...#.", "..#..", ".#...", "#..##", "...##"}},
    {U'&', {".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"}},
    {U'\'', {"#", "#", ".", ".", ".", ".", "."}},
    {U'(', {"..#", ".#.", "#..", "#..", "#..", ".#.", "..#"}},
    {U')', {"#..", ".#.", "..#", "..#", "..#", ".#.", "#.."}},
    {U'*', {"...", "#.#", ".#.", "###", ".#.", "#.#", "..."}},
    {U'+', {".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."}},
    {U',', {"..", "..", "..", "..", "..", ".#", ".#", "#."}},
    {U'-', {"....", "....", "....", "####", "....", "....", "...."}},
    {U'.', {".", ".", ".", ".", ".", ".", "#"}},
    {U'/', {"....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."}},
    {U'0', {".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."}},
    {U'1', {".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"}},
    {U'2', {".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"}},
    {U'3', {"#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."}},
    {U'4', {"...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."}},
    {U'5', {"#####", "#....", "####.", "....#", "....#", "#...#", ".###."}},
    {U'6', {"..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."}},
    {U'7', {"#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."}},
    {U'8', {".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."}},
    {U'9', {".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."}},
    {U':', {".", ".", "#", ".", ".", ".", "#"}},
    {U';', {"..", "..", ".#", "..", "..", "..", ".#", "#."}},
    {U'<', {"...#", "..#.", ".#..", "#...", ".#..", "..#.", "...#"}},
    {U'=', {".....", ".....", "#####", ".....", "#####", ".....", "....."}},
    {U'>', {"#...", ".#..", "..#.", "...#", "..#.", ".#..", "#..."}},
    {U'?', {".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."}},
    {U'@', {".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".####"}},
    {U'A', {".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"}},
    {U'B', {"####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."}},
    {U'C', {".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."}},
    {U'D', {"####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."}},
    {U'E', {"#####", "#....", "#....", "####.", "#....", "#....", "#####"}},
    {U'F', {"#####", "#....", "#....", "####.", "#....", "#....", "#...."}},
    {U'G', {".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"}},
    {U'H', {"#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"}},
    {U'I', {"###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"}},
    {U'J', {"..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."}},
    {U'K', {"#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"}},
    {U'L', {"#....", "#....", "#....", "#....", "#....", "#....", "#####"}},
    {U'M', {"#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"}},
    {U'N', {"#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"}},
    {U'O', {".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."}},
    {U'P', {"####.", "#...#", "#...#", "####.", "#....", "#....", "#...."}},
    {U'Q', {".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"}},
    {U'R', {"####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"}},
    {U'S', {".####", "#....", "#....", ".###.", "....#", "....#", "####."}},
    {U'T', {"#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."}},
    {U'U', {"#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."}},
    {U'V', {"#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."}},
    {U'W', {"#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."}},
    {U'X', {"#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"}},
    {U'Y', {"#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."}},
    {U'Z', {"#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"}},
    {U'[', {"##", "#.", "#.", "#.", "#.", "#.", "##"}},
    {U'\\', {"#....", "#....", ".#...", "..#..", "...#.", "....#", "....#"}},
    {U']', {"##", ".#", ".#", ".#", ".#", ".#", "##"}},
    {U'^', {"..#..", ".#.#.", "#...#", ".....", ".....", ".....", "....."}},
    {U'_', {".....", ".....", ".....", ".....", ".....", ".....", ".....", "#####"}},
    {U'`', {"#.", ".#", "..", "..", "..", "..", ".."}},
    {U'a', {".....", ".....", ".###.", "....#", ".####", "#...#", ".####"}},
    {U'b', {"#....", "#....", "####.", "#...#", "#...#", "#...#", "####."}},
    {U'c', {"....", "....", ".###", "#...", "#...", "#...", ".###"}},
    {U'd', {"....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"}},
    {U'e', {".....", ".....", ".###.", "#...#", "#####", "#....", ".###."}},
    {U'f', {"..##", ".#..", "####", ".#..", ".#..", ".#..", ".#.."}},
    {U'g', {".....", ".....", ".####", "#...#", "#...#", "#...#", ".####", "....#", ".###."}},
    {U'h', {"#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"}},
    {U'i', {"#", ".", "#", "#", "#", "#", "#"}},
    {U'j', {"..#", "...", "..#", "..#", "..#", "..#", "..#", "#.#", ".#."}},
    {U'k', {"#...", "#...", "#..#", "#.#.", "##..", "#.#.", "#..#"}},
    {U'l', {"##.", ".#.", ".#.", ".#.", ".#.", ".#.", "###"}},
    {U'm', {".....", ".....", "##.#.", "#.#.#", "#.#.#", "#.#.#", "#.#.#"}},
    {U'n', {".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"}},
    {U'o', {".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."}},
    {U'p', {".....", ".....", "####.", "#...#", "#...#", "#...#", "####.", "#....", "#...."}},
    {U'q', {".....", ".....", ".####", "#...#", "#...#", "#...#", ".####", "....#", "....#"}},
    {U'r', {"....", "....", "#.##", "##..", "#...", "#...", "#..."}},
    {U's', {".....", ".....", ".####", "#....", ".###.", "....#", "####."}},
    {U't', {".#..", ".#..", "####", ".#..", ".#..", ".#..", "..##"}},
    {U'u', {".....", ".....", "#...#", "#...#", "#...#", "#...#", ".####"}},
    {U'v', {".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."}},
    {U'w', {".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."}},
    {U'x', {".....", ".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"}},
    {U'y', {".....", ".....", "#...#", "#...#", "#...#", "#...#", ".####", "....#", ".###."}},
    {U'z', {".....", ".....", "#####", "...#.", "..#..", ".#...", "#####"}},
    {U'{', {"..#", ".#.", ".#.", "#..", ".#.", ".#.", "..#"}},
    {U'|', {"#", "#", "#", "#", "#", "#", "#", "#"}},
    {U'}', {"#..", ".#.", ".#.", "..#", ".#.", ".#.", "#.."}},
    {U'~', {".....", ".....", ".#...", "#.#.#", "...#.", ".....", "....."}},
    {U'\u00E9', {"...#.", "..#..", ".###.", "#...#", "#####", "#....", ".###."}},  // é
    {U'\u2014', {".......", ".......", ".......", "#######", ".......", ".......", "......."}},  // em dash
    {U'\u2026', {".....", ".....", ".....", ".....", ".....", ".....", "#.#.#"}},  // ellipsis
    {U'\u2665', {".....", ".#.#.", "#####", "#####", ".###.", "..#..", "....."}},  // heart
};
// clang-format on

constexpr int kNoInk = std::numeric_limits<int>::max() / 4;

// A glyph cut down to its ink, plus per-row profiles for auto-kerning.
struct TrimmedGlyph {
    const PixelGlyphDef* def = nullptr;
    int minCol = 0, maxCol = -1;
    int minRow = 0, maxRow = -1;
    std::array<int, kPixelGridRows> leftInk{};   // first ink column in the row (trimmed coords)
    std::array<int, kPixelGridRows> rightGap{};  // empty columns right of the row's last ink

    int width() const { return maxCol - minCol + 1; }
    int height() const { return maxRow - minRow + 1; }
    bool ink(int row, int col) const {
        return row < static_cast<int>(def->rows.size()) && def->rows[static_cast<std::size_t>(row)][static_cast<std::size_t>(col)] == '#';
    }
};

TrimmedGlyph trim(const PixelGlyphDef& def) {
    if (def.rows.empty() || def.rows.size() > static_cast<std::size_t>(kPixelGridRows)) {
        throw std::logic_error("pixel glyph has an invalid row count");
    }
    const std::size_t columns = def.rows.front().size();
    TrimmedGlyph t;
    t.def = &def;
    t.minCol = static_cast<int>(columns);
    t.minRow = kPixelGridRows;
    for (std::size_t r = 0; r < def.rows.size(); ++r) {
        if (def.rows[r].size() != columns) throw std::logic_error("pixel glyph rows differ in width");
        for (std::size_t c = 0; c < columns; ++c) {
            if (def.rows[r][c] != '#') continue;
            t.minCol = std::min(t.minCol, static_cast<int>(c));
            t.maxCol = std::max(t.maxCol, static_cast<int>(c));
            t.minRow = std::min(t.minRow, static_cast<int>(r));
            t.maxRow = std::max(t.maxRow, static_cast<int>(r));
        }
    }
    if (t.maxCol < 0) throw std::logic_error("pixel glyph has no ink");

    for (int r = 0; r < kPixelGridRows; ++r) {
        t.leftInk[static_cast<std::size_t>(r)] = kNoInk;
        t.rightGap[static_cast<std::size_t>(r)] = kNoInk;
        for (int c = t.minCol; c <= t.maxCol; ++c) {
            if (!t.ink(r, c)) continue;
            if (t.leftInk[static_cast<std::size_t>(r)] == kNoInk) t.leftInk[static_cast<std::size_t>(r)] = c - t.minCol;
            t.rightGap[static_cast<std::size_t>(r)] = t.maxCol - c;
        }
    }
    return t;
}

// The fewest empty columns between ink of `left` and ink of `right` in the same
// or adjacent rows (adjacent, so diagonal neighbours count as touching). Empty
// when the shapes never face each other, e.g. an apostrophe and a period: such
// pairs are left alone rather than slid over each other.
std::optional<int> inkGap(const TrimmedGlyph& left, const TrimmedGlyph& right) {
    int closest = kNoInk;
    for (int r = 0; r < kPixelGridRows; ++r) {
        const int gapLeft = left.rightGap[static_cast<std::size_t>(r)];
        if (gapLeft == kNoInk) continue;
        for (int dr = -1; dr <= 1; ++dr) {
            const int rr = r + dr;
            if (rr < 0 || rr >= kPixelGridRows) continue;
            const int gapRight = right.leftInk[static_cast<std::size_t>(rr)];
            if (gapRight == kNoInk) continue;
            closest = std::min(closest, gapLeft + gapRight);
        }
    }
    if (closest == kNoInk) return std::nullopt;
    return closest;
}

int nextPowerOfTwo(int v) {
    int p = 1;
    while (p < v) p <<= 1;
    return p;
}

} // namespace

std::span<const PixelGlyphDef> pixelFontGlyphs() { return kGlyphs; }

GeneratedFont generatePixelFont(const PixelFontOptions& options) {
    if (options.scale < 1 || options.padding < 0 || options.letterSpacing < 0 || options.spaceAdvance < 1 ||
        options.maxKernColumns < 0) {
        throw std::invalid_argument("generatePixelFont: invalid options");
    }
    const int s = options.scale;

    std::vector<TrimmedGlyph> trimmed;
    trimmed.reserve(kGlyphs.size());
    for (const PixelGlyphDef& def : kGlyphs) trimmed.push_back(trim(def));

    GeneratedFont out;
    Font& font = out.font;
    font.face = options.face;
    font.size = kPixelBaselineRow * s;
    font.lineHeight = (kPixelGridRows + 1) * s;  // one empty row between lines
    font.base = kPixelBaselineRow * s;
    font.pages = {options.pageFile};

    // Shelf packing: fill rows left to right, start a new shelf when a glyph
    // doesn't fit. Simple and good enough for ~100 small glyphs.
    struct Slot { int x, y; };
    std::vector<Slot> slots;
    slots.reserve(trimmed.size());
    int x = 0, y = 0, shelfHeight = 0;
    for (const TrimmedGlyph& t : trimmed) {
        const int cellW = t.width() * s + 2 * options.padding;
        const int cellH = t.height() * s + 2 * options.padding;
        if (cellW > options.atlasWidth) throw std::invalid_argument("generatePixelFont: atlasWidth too small");
        if (x + cellW > options.atlasWidth) {
            x = 0;
            y += shelfHeight;
            shelfHeight = 0;
        }
        slots.push_back({x + options.padding, y + options.padding});
        x += cellW;
        shelfHeight = std::max(shelfHeight, cellH);
    }
    font.scaleW = options.atlasWidth;
    font.scaleH = nextPowerOfTwo(y + shelfHeight);

    // White everywhere, ink only in alpha: filtering never darkens glyph edges
    // and vertex colors tint the text to anything.
    out.atlas = Image(font.scaleW, font.scaleH);
    for (std::size_t i = 0; i < out.atlas.rgba.size(); i += 4) {
        out.atlas.rgba[i] = out.atlas.rgba[i + 1] = out.atlas.rgba[i + 2] = 255;
    }

    for (std::size_t i = 0; i < trimmed.size(); ++i) {
        const TrimmedGlyph& t = trimmed[i];
        Glyph g;
        g.id = t.def->codepoint;
        g.x = slots[i].x;
        g.y = slots[i].y;
        g.width = t.width() * s;
        g.height = t.height() * s;
        g.xoffset = 0;
        g.yoffset = t.minRow * s;
        g.xadvance = (t.width() + options.letterSpacing) * s;
        g.page = 0;
        font.glyphs.emplace(g.id, g);

        for (int r = t.minRow; r <= t.maxRow; ++r) {
            for (int c = t.minCol; c <= t.maxCol; ++c) {
                if (!t.ink(r, c)) continue;
                for (int py = 0; py < s; ++py) {
                    for (int px = 0; px < s; ++px) {
                        out.atlas.pixel(g.x + (c - t.minCol) * s + px, g.y + (r - t.minRow) * s + py)[3] = 255;
                    }
                }
            }
        }
    }

    // Space has no ink, only an advance.
    font.glyphs.emplace(U' ', Glyph{U' ', 0, 0, 0, 0, 0, 0, options.spaceAdvance * s, 0});

    if (options.maxKernColumns > 0) {
        for (const TrimmedGlyph& a : trimmed) {
            for (const TrimmedGlyph& b : trimmed) {
                // letterSpacing columns already separate the pair; keep at least one.
                const auto gap = inkGap(a, b);
                if (!gap) continue;
                const int columns = std::min(*gap + options.letterSpacing - 1, options.maxKernColumns);
                if (columns > 0) font.addKerning(a.def->codepoint, b.def->codepoint, -columns * s);
            }
        }
    }
    return out;
}

} // namespace bmf
