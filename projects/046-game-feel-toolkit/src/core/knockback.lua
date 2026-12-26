--- Knockback: an impulse that slides to a stop over a set time.
--
-- Designers think "this hit pushes 90 px over 0.35 s", not "launch at
-- v0 with friction k". This module solves for the physics from those two
-- numbers.
--
-- Velocity decays exponentially, v(t) = v0 * e^(-k t). That gives a hard
-- initial jolt that eases out, which reads as weight. Position is the
-- exact integral, x(t) = v0/k * (1 - e^(-k t)), applied per step, so the
-- distance travelled is the same at 30, 60 or 144 FPS (a plain
-- `v = v * friction` per frame would not be).
--
-- k is chosen so only `residual` of the speed is left at the end; then the
-- slide stops dead, and v0 is scaled so the total is exactly `distance`.

local Check = require("core.check")

local Knockback = {}
Knockback.__index = Knockback

function Knockback.validate(config)
  Check.table("knockback", config)
  Check.range("knockback.residual", config.residual, 1e-6, 0.5)
end

function Knockback.new(config)
  Knockback.validate(config)
  return setmetatable({
    residual = config.residual,
    vx = 0,
    vy = 0,
    rate = 0,
    remaining = 0,
  }, Knockback)
end

--- Push along (dx, dy) for `distance` units, finishing after `duration` s.
-- A new hit replaces the current slide: the latest hit is the one the
-- player expects to see.
function Knockback:apply(dx, dy, distance, duration)
  Check.number("knockback dx", dx)
  Check.number("knockback dy", dy)
  Check.non_negative("knockback distance", distance)
  Check.positive("knockback duration", duration)
  local length = math.sqrt(dx * dx + dy * dy)
  if length == 0 then
    error("knockback direction must not be zero", 2)
  end
  self.rate = -math.log(self.residual) / duration
  local speed = distance * self.rate / (1 - self.residual)
  self.vx = dx / length * speed
  self.vy = dy / length * speed
  self.remaining = duration
end

--- Advance the slide; returns the displacement for this step.
function Knockback:update(dt)
  if self.remaining <= 0 or dt <= 0 then
    return 0, 0
  end
  local step = math.min(dt, self.remaining)
  local decay = math.exp(-self.rate * step)
  local travel = (1 - decay) / self.rate
  local mx, my = self.vx * travel, self.vy * travel
  self.vx, self.vy = self.vx * decay, self.vy * decay
  self.remaining = self.remaining - step
  if self.remaining <= 0 then
    self.vx, self.vy, self.remaining = 0, 0, 0
  end
  return mx, my
end

--- True while sliding; games use this as hit-stun (no control).
function Knockback:active()
  return self.remaining > 0
end

return Knockback
