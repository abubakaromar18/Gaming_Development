--- Speed ramping as a closed-form curve.
--
--   speed(t)    = max - (max - start) * e^(-t / tau)
--   distance(t) = max * t - (max - start) * tau * (1 - e^(-t / tau))
--
-- Speed climbs quickly at first and then levels off, so the opening feels
-- like progress and the late game stays humanly playable. Because distance is
-- the exact integral rather than a running sum of speed * dt, it doesn't
-- depend on the step size, and it can be inverted: time_at(distance) lets the
-- course be designed in seconds and placed in pixels.

local Ramp = {}
Ramp.__index = Ramp

local NEWTON_LIMIT = 60
local TOLERANCE = 1e-9

function Ramp.new(start_speed, max_speed, ramp_time)
  if not (start_speed > 0 and max_speed >= start_speed and ramp_time > 0) then
    error("ramp needs 0 < start_speed <= max_speed and ramp_time > 0", 2)
  end
  return setmetatable({ start = start_speed, max = max_speed, tau = ramp_time }, Ramp)
end

--- 0 at the start of a run, approaching 1 at top speed.
function Ramp:progress(t)
  return 1 - math.exp(-t / self.tau)
end

function Ramp:speed(t)
  return self.start + (self.max - self.start) * self:progress(t)
end

function Ramp:distance(t)
  return self.max * t - (self.max - self.start) * self.tau * self:progress(t)
end

--- Inverse of distance(), by Newton's method. distance() is convex and
-- increasing, and x / start is never too small, so each iteration walks down
-- toward the root without overshooting.
function Ramp:time_at(x)
  if x < 0 then
    error("distance must be >= 0", 2)
  end
  local t = x / self.start
  for _ = 1, NEWTON_LIMIT do
    local delta = (self:distance(t) - x) / self:speed(t)
    t = t - delta
    if math.abs(delta) < TOLERANCE then
      break
    end
  end
  return math.max(t, 0)
end

return Ramp
