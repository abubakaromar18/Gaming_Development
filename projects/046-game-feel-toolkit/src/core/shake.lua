--- Trauma-based screen shake.
--
-- Hits add *trauma* (0..1) instead of setting a shake amount directly.
-- Trauma decays linearly over time, and the visible shake is trauma^exponent
-- (usually squared). That curve is the whole trick:
--   * small hits barely move the camera (0.3 trauma -> 9% shake),
--   * big hits stack into a violent shake that settles quickly,
--   * several hits in a row add up naturally, capped at 1.
-- Offsets come from smooth noise, one channel each for x, y and rotation,
-- so the camera wobbles rather than jitters.

local Check = require("core.check")
local Noise = require("core.noise")

local Shake = {}
Shake.__index = Shake

function Shake.validate(config)
  Check.table("shake", config)
  Check.non_negative("shake.max_offset", config.max_offset)
  Check.non_negative("shake.max_angle", config.max_angle)
  Check.positive("shake.frequency", config.frequency)
  Check.positive("shake.decay", config.decay)
  Check.range("shake.exponent", config.exponent, 1, 4)
end

function Shake.new(config, rng)
  Shake.validate(config)
  return setmetatable({
    config = config,
    trauma = 0,
    time = 0,
    noise_x = Noise.new(rng),
    noise_y = Noise.new(rng),
    noise_angle = Noise.new(rng),
  }, Shake)
end

--- Add trauma; the total stays within [0, 1].
function Shake:add(amount)
  Check.number("trauma", amount)
  self.trauma = Check.clamp(self.trauma + amount, 0, 1)
end

function Shake:reset()
  self.trauma = 0
end

function Shake:update(dt)
  self.time = self.time + dt
  self.trauma = math.max(0, self.trauma - self.config.decay * dt)
end

--- How strong the shake is right now, in [0, 1].
function Shake:intensity()
  return self.trauma ^ self.config.exponent
end

--- Camera offset: dx, dy in pixels and an angle in radians.
function Shake:offset()
  local s = self:intensity()
  if s == 0 then
    return 0, 0, 0
  end
  local t = self.time * self.config.frequency
  local c = self.config
  return c.max_offset * s * self.noise_x:sample(t),
    c.max_offset * s * self.noise_y:sample(t),
    c.max_angle * s * self.noise_angle:sample(t)
end

return Shake
