--- Stateless hash: (seed, cell, channel) -> number in [0, 1).
--
-- An RNG answers "what comes next?", so reading item 5000 means generating
-- the 4999 before it. A hash answers "what is at cell 5000?" directly, which
-- is what endless scenery needs: cells can leave the screen, come back, or be
-- visited in any order and always look the same, with nothing stored.
--
-- Squaring the low half breaks the linear patterns a plain multiply would
-- leave between neighboring cells. Every product stays below 2^53, so LuaJIT,
-- Lua 5.1 and Lua 5.4 agree on every value.

local MODULUS = 2147483647 -- 2^31 - 1
local ROUNDS = 3

local function mix(h)
  local low = h % 65536
  local high = (h - low) / 65536
  return (low * low + high * 48271 + low * 69621 + 12345) % MODULUS
end

local function hash(seed, cell, channel)
  local h = (seed % MODULUS * 16807 + cell % MODULUS * 48271 + channel * 630360016) % MODULUS
  for _ = 1, ROUNDS do
    h = mix(h)
  end
  return h / MODULUS
end

return hash
