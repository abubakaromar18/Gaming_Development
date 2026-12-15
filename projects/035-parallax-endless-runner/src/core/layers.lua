--- The scenery, back to front, as data. Adding a layer means adding a row.
--
-- Loop layers: `base` and `rise` are the silhouette's lowest point and
-- extra height above the ground line; the rest feeds Ridge.generate. Scatter
-- layers: `style` names the renderer's drawing routine. `haze` is how much of
-- the sky color washes over a layer (atmospheric perspective).
--
-- The factors grow roughly geometrically because apparent speed falls off as
-- 1 / depth; evenly spaced factors read as flat cardboard. A loop repeats
-- every period / factor px of running, so the repeat distances are kept
-- different and the layers never line up the same way twice in a normal run.

return {
  { name = "stars", kind = "scatter", style = "star", factor = 0.01,
    cell = 14, chance = 0.7, size = { 0.6, 1.8 }, reach = 2, haze = 0 },
  { name = "clouds", kind = "scatter", style = "cloud", factor = 0.05, drift = 7,
    cell = 210, chance = 0.75, size = { 0.6, 1.5 }, reach = 70, haze = 0 },
  { name = "mountains", kind = "loop", factor = 0.1,
    period = 1280, samples = 160, cells = 5, octaves = 5, jagged = true,
    base = 60, rise = 190, haze = 0.72 },
  { name = "far hills", kind = "loop", factor = 0.2,
    period = 1500, samples = 150, cells = 6, octaves = 3,
    base = 40, rise = 115, haze = 0.5 },
  { name = "near hills", kind = "loop", factor = 0.38,
    period = 1130, samples = 120, cells = 4, octaves = 3,
    base = 10, rise = 90, haze = 0.28 },
  { name = "trees", kind = "scatter", style = "tree", factor = 0.62,
    cell = 66, chance = 0.62, size = { 0.7, 1.35 }, reach = 30, haze = 0.12 },
  { name = "ground", kind = "scatter", style = "pebble", factor = 1,
    cell = 34, chance = 0.8, size = { 0.6, 1.6 }, reach = 12, haze = 0 },
  -- In front of the runner, but below the ground line so it never hides an
  -- obstacle.
  { name = "grass", kind = "scatter", style = "grass", factor = 1.55, foreground = true,
    cell = 46, chance = 0.85, size = { 0.8, 1.5 }, reach = 20, haze = 0 },
}
