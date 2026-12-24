#include "core/TextLayout.hpp"

#include <algorithm>

namespace bmf {

namespace {

constexpr float kFitEpsilon = 1e-3f;

enum class ItemKind { Glyph, Space, Newline };

// One input character resolved against the font.
struct Item {
    ItemKind kind;
    const Glyph* glyph;  // null for newlines and for spaces the font lacks
    char32_t codepoint;  // code point actually drawn (the fallback, if substituted)
    float scale;
    float advance;       // already scaled
    std::size_t charIndex;
};

struct Placement {
    std::size_t item;
    float pen;
};

struct BuiltLine {
    std::vector<Placement> placements;
    float width = 0;
    float height = 0;
    float baselineOffset = 0;
    bool hardBreak = false;
};

class LineBreaker {
public:
    LineBreaker(const Font& font, const LayoutOptions& options, const std::vector<Item>& items)
        : font_(font), options_(options), items_(items) {}

    std::vector<BuiltLine> run() {
        const bool wrap = options_.maxWidth > 0.0f;
        std::size_t i = 0;
        while (i < items_.size()) {
            if (items_[i].kind == ItemKind::Newline) {
                lastScale_ = items_[i].scale;
                finishLine(true);
                ++i;
                continue;
            }

            const std::size_t spaces = i;
            while (i < items_.size() && items_[i].kind == ItemKind::Space) ++i;
            const std::size_t word = i;
            while (i < items_.size() && items_[i].kind == ItemKind::Glyph) ++i;
            const std::size_t wordEnd = i;

            if (word == wordEnd || !wrap || fits(spaces, wordEnd)) {
                placeRange(spaces, wordEnd);
            } else if (hasGlyph_) {
                // Soft wrap: the spaces become the break and are dropped.
                finishLine(false);
                if (fits(word, wordEnd)) {
                    placeRange(word, wordEnd);
                } else {
                    placeSplitting(word, wordEnd);
                }
            } else {
                // Leading spaces (indentation) on a line whose first word is too long.
                placeRange(spaces, word);
                placeSplitting(word, wordEnd);
            }
        }
        if (!current_.placements.empty() || lines_.empty() || lines_.back().hardBreak) finishLine(false);
        return std::move(lines_);
    }

private:
    float kern(const Item& item) const {
        if (!options_.kerning || prevCodepoint_ == 0 || prevScale_ != item.scale) return 0.0f;
        return static_cast<float>(font_.kerningFor(prevCodepoint_, item.codepoint)) * item.scale;
    }

    // Would items [begin, end) end inside the wrap width if appended now?
    bool fits(std::size_t begin, std::size_t end) const {
        float pen = pen_;
        float right = width_;
        char32_t prev = prevCodepoint_;
        float prevScale = prevScale_;
        for (std::size_t k = begin; k < end; ++k) {
            const Item& item = items_[k];
            if (options_.kerning && prev != 0 && prevScale == item.scale) {
                pen += static_cast<float>(font_.kerningFor(prev, item.codepoint)) * item.scale;
            }
            pen += item.advance;
            if (item.kind == ItemKind::Glyph) right = pen;
            prev = item.codepoint;
            prevScale = item.scale;
        }
        return right <= options_.maxWidth + kFitEpsilon;
    }

    void place(std::size_t k) {
        const Item& item = items_[k];
        pen_ += kern(item);
        current_.placements.push_back({k, pen_});
        pen_ += item.advance;
        if (item.kind == ItemKind::Glyph) {
            width_ = pen_;
            hasGlyph_ = true;
        }
        prevCodepoint_ = item.codepoint;
        prevScale_ = item.scale;
        lastScale_ = item.scale;
    }

    void placeRange(std::size_t begin, std::size_t end) {
        for (std::size_t k = begin; k < end; ++k) place(k);
    }

    // A word longer than the line: break between characters.
    void placeSplitting(std::size_t begin, std::size_t end) {
        for (std::size_t k = begin; k < end; ++k) {
            if (hasGlyph_ && !fits(k, k + 1)) finishLine(false);
            place(k);
        }
    }

    void finishLine(bool hardBreak) {
        float maxScale = 0.0f;
        for (const Placement& p : current_.placements) maxScale = std::max(maxScale, items_[p.item].scale);
        if (maxScale == 0.0f) maxScale = lastScale_;

        current_.width = width_;
        current_.height = static_cast<float>(font_.lineHeight) * maxScale;
        current_.baselineOffset = static_cast<float>(font_.base) * maxScale;
        current_.hardBreak = hardBreak;
        lines_.push_back(std::move(current_));

        current_ = {};
        pen_ = 0.0f;
        width_ = 0.0f;
        hasGlyph_ = false;
        prevCodepoint_ = 0;
        prevScale_ = 0.0f;
    }

    const Font& font_;
    const LayoutOptions& options_;
    const std::vector<Item>& items_;

    std::vector<BuiltLine> lines_;
    BuiltLine current_;
    float pen_ = 0.0f;
    float width_ = 0.0f;
    bool hasGlyph_ = false;
    char32_t prevCodepoint_ = 0;
    float prevScale_ = 0.0f;
    float lastScale_ = 1.0f;
};

std::vector<Item> resolveItems(const Font& font, std::span<const StyledChar> chars, const LayoutOptions& options,
                               std::size_t& missing) {
    const Glyph* spaceGlyph = font.find(U' ');
    const float spaceAdvance = spaceGlyph ? static_cast<float>(spaceGlyph->xadvance)
                                          : static_cast<float>(std::max(1, font.lineHeight / 4));
    const Glyph* fallback = font.find(options.fallback);

    std::vector<Item> items;
    items.reserve(chars.size());
    for (std::size_t i = 0; i < chars.size(); ++i) {
        const StyledChar& c = chars[i];
        const float scale = c.style.scale;
        if (c.codepoint == U'\n') {
            items.push_back({ItemKind::Newline, nullptr, U'\n', scale, 0.0f, i});
        } else if (c.codepoint == U' ') {
            items.push_back({ItemKind::Space, spaceGlyph, U' ', scale, spaceAdvance * scale, i});
        } else if (c.codepoint == U'\t') {
            const float advance = spaceAdvance * static_cast<float>(std::max(1, options.tabWidthInSpaces)) * scale;
            items.push_back({ItemKind::Space, nullptr, U'\t', scale, advance, i});
        } else if (c.codepoint < 0x20 || c.codepoint == 0x7F) {
            continue;  // other control characters (e.g. '\r') take no space
        } else if (const Glyph* g = font.find(c.codepoint)) {
            items.push_back({ItemKind::Glyph, g, c.codepoint, scale, static_cast<float>(g->xadvance) * scale, i});
        } else {
            ++missing;
            if (fallback) {
                items.push_back(
                    {ItemKind::Glyph, fallback, options.fallback, scale, static_cast<float>(fallback->xadvance) * scale, i});
            }
        }
    }
    return items;
}

} // namespace

TextLayout layoutText(const Font& font, std::span<const StyledChar> chars, const LayoutOptions& options) {
    TextLayout layout;
    const std::vector<Item> items = resolveItems(font, chars, options, layout.missingGlyphs);
    const std::vector<BuiltLine> lines = LineBreaker(font, options, items).run();

    for (const BuiltLine& line : lines) layout.width = std::max(layout.width, line.width);
    const float alignWidth = options.maxWidth > 0.0f ? options.maxWidth : layout.width;

    float y = 0.0f;
    for (std::size_t lineIndex = 0; lineIndex < lines.size(); ++lineIndex) {
        const BuiltLine& built = lines[lineIndex];
        LineInfo info;
        info.top = y;
        info.height = built.height;
        info.baseline = y + built.baselineOffset;
        info.width = built.width;
        info.endsWithHardBreak = built.hardBreak;
        const float slack = std::max(0.0f, alignWidth - built.width);
        info.x = options.align == Align::Center ? slack * 0.5f : (options.align == Align::Right ? slack : 0.0f);
        info.firstGlyph = layout.glyphs.size();

        for (const Placement& p : built.placements) {
            const Item& item = items[p.item];
            if (item.kind != ItemKind::Glyph || item.glyph->width == 0 || item.glyph->height == 0) continue;
            const Glyph& g = *item.glyph;
            const StyledChar& source = chars[item.charIndex];

            PlacedGlyph out;
            // Glyphs of different scales share the line's baseline: each glyph's
            // own top-of-line is base*scale above it.
            out.x = info.x + p.pen + static_cast<float>(g.xoffset) * item.scale;
            out.y = info.baseline - static_cast<float>(font.base) * item.scale + static_cast<float>(g.yoffset) * item.scale;
            out.w = static_cast<float>(g.width) * item.scale;
            out.h = static_cast<float>(g.height) * item.scale;
            out.srcX = g.x;
            out.srcY = g.y;
            out.srcW = g.width;
            out.srcH = g.height;
            out.page = g.page;
            out.color = source.style.color;
            out.effects = source.style.effects;
            out.charIndex = item.charIndex;
            out.line = lineIndex;
            layout.glyphs.push_back(out);
        }
        info.glyphCount = layout.glyphs.size() - info.firstGlyph;
        layout.lines.push_back(info);
        y += built.height * options.lineSpacing;
    }
    if (!layout.lines.empty()) layout.height = layout.lines.back().top + layout.lines.back().height;
    return layout;
}

} // namespace bmf
