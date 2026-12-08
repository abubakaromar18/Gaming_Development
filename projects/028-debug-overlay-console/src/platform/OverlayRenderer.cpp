#include "platform/OverlayRenderer.hpp"

#include <raylib.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <format>
#include <string>

namespace {

constexpr int kFont = 18;
constexpr int kLineHeight = 20;
constexpr int kMargin = 10;

constexpr std::array<Color, dbg::BallSim::kPaletteSize> kBallPalette = {{
    {239, 71, 111, 255},
    {255, 209, 102, 255},
    {6, 214, 160, 255},
    {17, 138, 178, 255},
    {155, 93, 229, 255},
    {241, 133, 63, 255},
}};

constexpr Color kPanel = {10, 12, 20, 190};
constexpr Color kGood = {80, 220, 120, 255};
constexpr Color kWarn = {250, 200, 60, 255};
constexpr Color kBad = {240, 70, 70, 255};

Color severityColor(dbg::Severity s) {
    switch (s) {
    case dbg::Severity::Echo: return {150, 160, 180, 255};
    case dbg::Severity::Info: return RAYWHITE;
    case dbg::Severity::Warning: return kWarn;
    case dbg::Severity::Error: return kBad;
    }
    return RAYWHITE;
}

// Green within budget, yellow up to 2x, red beyond: the same thresholds the
// eye uses on the graph's budget lines.
Color budgetColor(double seconds, double budget) {
    if (seconds <= budget) return kGood;
    if (seconds <= 2.0 * budget) return kWarn;
    return kBad;
}

} // namespace

void OverlayRenderer::draw(const dbg::DebugGame& game, const ConsoleInput& input) const {
    ClearBackground({24, 26, 38, 255});
    drawWorld(game);
    if (game.showHud()) drawHud(game);
    if (game.showWatches()) drawWatches(game);
    if (game.showGraph()) drawFrameGraph(game);
    if (input.openness() > 0.0f) drawConsole(game, input);
}

void OverlayRenderer::drawWorld(const dbg::DebugGame& game) const {
    for (const dbg::Ball& b : game.sim().balls()) {
        DrawCircleV({b.x, b.y}, b.radius, kBallPalette[b.paletteIndex]);
    }
}

void OverlayRenderer::drawHud(const dbg::DebugGame& game) const {
    const dbg::FrameStats& s = game.frameStats();
    const std::string line1 = std::format("FPS {:.0f}   frame {:.2f} ms", s.fps(), s.latest() * 1e3);
    const std::string line2 = std::format("avg {:.2f}  p99 {:.2f}  max {:.2f} ms", s.average() * 1e3,
                                          s.percentile(99.0) * 1e3, s.max() * 1e3);
    const int width = std::max(MeasureText(line1.c_str(), kFont), MeasureText(line2.c_str(), kFont));
    DrawRectangle(kMargin, kMargin, width + 2 * kMargin, 2 * kLineHeight + kMargin, kPanel);
    DrawText(line1.c_str(), 2 * kMargin, kMargin + 5, kFont,
             budgetColor(s.percentile(99.0), game.frameBudgetSeconds()));
    DrawText(line2.c_str(), 2 * kMargin, kMargin + 5 + kLineHeight, kFont, RAYWHITE);
}

void OverlayRenderer::drawWatches(const dbg::DebugGame& game) const {
    const auto& entries = game.watches().entries();
    if (entries.empty()) return;

    int keyWidth = 0;
    int valueWidth = 0;
    for (const auto& e : entries) {
        keyWidth = std::max(keyWidth, MeasureText(e.key.c_str(), kFont));
        valueWidth = std::max(valueWidth, MeasureText(e.value.c_str(), kFont));
    }
    const int panelWidth = keyWidth + valueWidth + 4 * kMargin;
    const int x = GetScreenWidth() - panelWidth - kMargin;
    const int height = static_cast<int>(entries.size()) * kLineHeight + kMargin;
    DrawRectangle(x, kMargin, panelWidth, height, kPanel);

    int y = kMargin + 5;
    for (const auto& e : entries) {
        const Color c = e.stale ? Color{110, 110, 120, 255} : RAYWHITE;
        DrawText(e.key.c_str(), x + kMargin, y, kFont, e.stale ? c : Color{140, 200, 255, 255});
        DrawText(e.value.c_str(), x + 3 * kMargin + keyWidth, y, kFont, c);
        y += kLineHeight;
    }
}

void OverlayRenderer::drawFrameGraph(const dbg::DebugGame& game) const {
    const dbg::FrameStats& s = game.frameStats();
    constexpr int kWidth = 480;
    constexpr int kHeight = 120;
    const int x0 = kMargin;
    const int y0 = GetScreenHeight() - kHeight - kMargin;

    DrawRectangle(x0, y0, kWidth, kHeight, kPanel);
    const double budget = game.frameBudgetSeconds();
    const double ceiling = s.graphCeiling(budget);
    auto yFor = [&](double seconds) {
        return static_cast<float>(y0 + kHeight) - static_cast<float>(seconds / ceiling) * kHeight;
    };

    // One bar per frame, newest on the right, so a hitch scrolls left.
    const float barWidth = static_cast<float>(kWidth) / static_cast<float>(s.capacity());
    const std::size_t offset = s.capacity() - s.count();
    for (std::size_t i = 0; i < s.count(); ++i) {
        const double t = s.at(i);
        const float top = yFor(t);
        DrawRectangleRec({static_cast<float>(x0) + static_cast<float>(offset + i) * barWidth, top,
                          std::max(1.0f, barWidth - 0.5f), static_cast<float>(y0 + kHeight) - top},
                         budgetColor(t, budget));
    }

    // Budget line (e.g. 16.7 ms for 60 FPS) and 2x budget line.
    for (const double line : {budget, 2.0 * budget}) {
        const int y = static_cast<int>(std::lround(yFor(line)));
        DrawLine(x0, y, x0 + kWidth, y, Fade(RAYWHITE, 0.5f));
        const std::string label = std::format("{:.1f} ms", line * 1e3);
        DrawText(label.c_str(), x0 + kWidth - MeasureText(label.c_str(), 14) - 4, y - 15, 14,
                 Fade(RAYWHITE, 0.8f));
    }
    const std::string caption = std::format("frame time (last {})  {} over budget", s.capacity(),
                                            s.countOver(budget));
    DrawText(caption.c_str(), x0 + 6, y0 + 4, 14, Fade(RAYWHITE, 0.8f));
}

void OverlayRenderer::drawConsole(const dbg::DebugGame& game, const ConsoleInput& input) const {
    const int screenW = GetScreenWidth();
    const int fullHeight = GetScreenHeight() / 2;
    // Ease-out so the drawer decelerates as it lands.
    const float t = input.openness();
    const float eased = 1.0f - (1.0f - t) * (1.0f - t);
    const int height = static_cast<int>(static_cast<float>(fullHeight) * eased);
    const int top = height - fullHeight; // slides down from above the screen

    DrawRectangle(0, top, screenW, fullHeight, {8, 10, 16, 235});
    DrawRectangle(0, top + fullHeight - 2, screenW, 2, {90, 160, 255, 255});

    // Input line.
    const int inputY = top + fullHeight - kLineHeight - 6;
    const dbg::LineEditor& editor = input.editor();
    const std::string prompt = "] " + editor.text();
    DrawText(prompt.c_str(), kMargin, inputY, kFont, RAYWHITE);
    if (std::fmod(GetTime(), 1.0) < 0.6) { // blink: presentation-only use of the clock
        const std::string beforeCursor = "] " + editor.text().substr(0, editor.cursor());
        const int cx = kMargin + MeasureText(beforeCursor.c_str(), kFont);
        DrawRectangle(cx, inputY, 2, kFont, RAYWHITE);
    }

    // Log, newest at the bottom, honoring scroll-back.
    const auto& lines = game.console().lines();
    const std::size_t visible = static_cast<std::size_t>(std::max(0, (fullHeight - 40) / kLineHeight));
    const std::size_t end = lines.size() - std::min(input.scrollBack(), lines.size());
    const std::size_t begin = end > visible ? end - visible : 0;
    int y = inputY - kLineHeight - 4;
    for (std::size_t i = end; i > begin; --i) {
        const dbg::LogLine& line = lines[i - 1];
        DrawText(line.text.c_str(), kMargin, y, kFont, severityColor(line.severity));
        y -= kLineHeight;
    }
    if (input.scrollBack() > 0) {
        const std::string marker = std::format("^ scrolled back {} lines (PgDn) ^", input.scrollBack());
        DrawText(marker.c_str(), screenW - MeasureText(marker.c_str(), 14) - kMargin, inputY + 2, 14, kWarn);
    }
}
