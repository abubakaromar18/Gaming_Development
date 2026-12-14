#pragma once

#include <vector>

#include "core/EmitterConfig.hpp"

// Ready-made effect definitions. They are plain data built with the same
// EmitterConfig a designer (or a JSON loader) would fill in; nothing in the
// simulation knows about any particular preset.
namespace fx::presets {

EmitterConfig explosion();   // one radial burst, hot core fading to smoke
EmitterConfig sparks();      // upward cone of additive sparks that fall
EmitterConfig smokePuff();   // slow, growing, fading grey puff
EmitterConfig confetti();    // three repeating bursts with random tints
EmitterConfig fountain();    // looping continuous stream under gravity
EmitterConfig fire();        // looping rising flame, shrinking as it cools

// All presets in a stable order (the demo binds them to keys 1-6).
std::vector<EmitterConfig> all();

} // namespace fx::presets
