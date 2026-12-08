#pragma once

#include "core/DebugGame.hpp"
#include "platform/ConsoleInput.hpp"

// Draws the world and every debug layer on top of it with raylib. Reads core
// state only; it never changes the simulation.
class OverlayRenderer {
public:
    void draw(const dbg::DebugGame& game, const ConsoleInput& input) const;

private:
    void drawWorld(const dbg::DebugGame& game) const;
    void drawHud(const dbg::DebugGame& game) const;
    void drawWatches(const dbg::DebugGame& game) const;
    void drawFrameGraph(const dbg::DebugGame& game) const;
    void drawConsole(const dbg::DebugGame& game, const ConsoleInput& input) const;
};
