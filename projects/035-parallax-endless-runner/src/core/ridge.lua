--- Seamless silhouettes: fractal value noise on a lattice that wraps.
--
-- A tile loops without a seam when its right edge continues into its left
-- edge. Instead of drawing a tile and patching its edges, the noise itself is
-- periodic: every octave has a whole number of lattice cells per tile, and
-- the last cell interpolates back to the first lattice value.

local Ridge = {}

local function smoothstep(u)
  return u * u * (3 - 2 * u)
end

local function linear(u)
  return u
end

local function octave(rng, cells, ease)
  local lattice = {}
  for i = 0, cells - 1 do
    lattice[i] = rng:next()
  end
  return function(phase) -- phase in [0, 1) across the tile
    local position = phase * cells
    local i = math.floor(position)
    local a, b = lattice[i % cells], lattice[(i + 1) % cells]
    return a + (b - a) * ease(position - i)
  end
end

--- Samples one tile: `samples + 1` heights in [0, 1], where the last equals
-- the first so neighboring copies share their edge vertex exactly.
-- options: samples, cells (peaks in the first octave), octaves, jagged.
function Ridge.generate(rng, options)
  local samples, cells, octaves = options.samples, options.cells, options.octaves
  if samples < 2 or cells < 1 or cells % 1 ~= 0 or octaves < 1 then
    error("ridge needs samples >= 2, a whole number of cells >= 1 and octaves >= 1", 2)
  end
  local ease = options.jagged and linear or smoothstep
  local layers, total = {}, 0
  for o = 1, octaves do
    local amplitude = 0.5 ^ (o - 1)
    layers[o] = { at = octave(rng, cells * 2 ^ (o - 1), ease), amplitude = amplitude }
    total = total + amplitude
  end
  local heights = {}
  for i = 0, samples do
    local phase = (i % samples) / samples
    local sum = 0
    for _, layer in ipairs(layers) do
      sum = sum + layer.at(phase) * layer.amplitude
    end
    heights[i + 1] = sum / total
  end
  return heights
end

return Ridge
