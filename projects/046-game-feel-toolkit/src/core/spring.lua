--- Damped spring, parameterized the way designers think about it.
--
-- Instead of stiffness and damping coefficients, a spring takes:
--   frequency: oscillations per second (how snappy)
--   damping:   damping ratio; < 1 wobbles, 1 settles fastest with no
--              overshoot, > 1 creeps back slowly
-- These map to the physics as k = (2*pi*f)^2 and c = 2*zeta*(2*pi*f).
--
-- Integration is semi-implicit Euler with fixed substeps, so a long frame
-- (a hitch, a breakpoint) can't make the spring explode.

local Check = require("core.check")

local Spring = {}
Spring.__index = Spring

local MAX_STEP = 1 / 240
local TWO_PI = 2 * math.pi

function Spring.new(frequency, damping, target)
  Check.positive("spring frequency", frequency)
  Check.range("spring damping", damping, 0, 10)
  Check.number("spring target", target)
  return setmetatable({
    omega = TWO_PI * frequency,
    damping = damping,
    target = target,
    value = target,
    velocity = 0,
  }, Spring)
end

function Spring:update(dt)
  if dt <= 0 then
    return
  end
  local steps = math.ceil(dt / MAX_STEP)
  local h = dt / steps
  local omega, zeta = self.omega, self.damping
  for _ = 1, steps do
    local accel = -omega * omega * (self.value - self.target) - 2 * zeta * omega * self.velocity
    self.velocity = self.velocity + accel * h
    self.value = self.value + self.velocity * h
  end
end

--- True once the spring is (visually) back at rest.
function Spring:settled(tolerance)
  tolerance = tolerance or 1e-3
  return math.abs(self.value - self.target) < tolerance and math.abs(self.velocity) < tolerance
end

return Spring
