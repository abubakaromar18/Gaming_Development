--- The runner's vertical motion: jump, short hop, dive and duck.
-- The runner never moves sideways; the world scrolls past instead.
--
-- Gravity and takeoff speed are derived from the jump height and apex time a
-- designer actually cares about: g = 2h / t^2, v = 2h / t.

local Runner = {}
Runner.__index = Runner

function Runner.new(config)
  return setmetatable({
    config = config,
    gravity = 2 * config.jump_height / config.apex_time ^ 2,
    takeoff = 2 * config.jump_height / config.apex_time,
    y = 0, -- feet above the ground
    velocity = 0, -- up is positive
    grounded = true,
    ducking = false,
    buffer = 0, -- time left in which a remembered press still counts
    landed_for = math.huge, -- time since touchdown, for the landing dust
  }, Runner)
end

function Runner:height()
  return self.ducking and self.config.duck_height or self.config.stand_height
end

function Runner:current_gravity(controls)
  if controls.duck then
    return self.gravity * self.config.dive_gravity
  elseif self.velocity > 0 and not controls.jump then
    return self.gravity * self.config.release_gravity
  end
  return self.gravity
end

--- controls: jump_pressed (edge), jump and duck (held).
function Runner:step(controls, dt)
  if controls.jump_pressed then
    self.buffer = self.config.jump_buffer
  end
  if self.grounded and self.buffer > 0 then
    self.grounded = false
    self.velocity = self.takeoff
    self.buffer = 0
  end
  self.buffer = math.max(self.buffer - dt, 0)
  self.landed_for = self.landed_for + dt

  if not self.grounded then
    -- Exact for constant acceleration, so the apex really is jump_height.
    local g = self:current_gravity(controls)
    self.y = self.y + self.velocity * dt - 0.5 * g * dt * dt
    self.velocity = self.velocity - g * dt
    if self.y <= 0 then
      self.y, self.velocity = 0, 0
      self.grounded = true
      self.landed_for = 0
    end
  end
  -- In the air the duck key only dives; the hitbox shrinks on the ground.
  self.ducking = self.grounded and controls.duck == true
end

return Runner
