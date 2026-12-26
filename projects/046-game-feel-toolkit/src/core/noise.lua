--- Seeded 1D value noise in [-1, 1].
--
-- Screen shake built from math.random() every frame looks like static: the
-- camera teleports to a new spot 60 times a second. Sampling smooth noise
-- instead gives a shake that moves continuously, and its frequency (how
-- fast we walk along the noise) becomes a tuning knob of its own.
--
-- A lattice of random values is filled once from the injected RNG; between
-- lattice points we blend with smoothstep, so the curve and its slope are
-- continuous. The lattice wraps every PERIOD units.

local Noise = {}
Noise.__index = Noise

local PERIOD = 256

function Noise.new(rng)
  local values = {}
  for i = 0, PERIOD - 1 do
    values[i] = rng:next() * 2 - 1
  end
  return setmetatable({ values = values }, Noise)
end

local function smoothstep(t)
  return t * t * (3 - 2 * t)
end

--- Noise value at position x. |result| <= 1 for every x.
function Noise:sample(x)
  local i = math.floor(x)
  local a = self.values[i % PERIOD]
  local b = self.values[(i + 1) % PERIOD]
  return a + (b - a) * smoothstep(x - i)
end

Noise.PERIOD = PERIOD

return Noise
