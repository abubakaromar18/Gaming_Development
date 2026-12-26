--- Autopilot that shows off every preset: walk up to a dummy, jab it a
-- couple of times, finish with a heavy hit, hop now and then, and set off
-- a blast when dummies bunch up against the wall.
--
-- It drives the arena through the same controls table a player uses, so
-- it doubles as an attract mode and as a long-running test driver.

local Demo = {}
Demo.__index = Demo

local JUMP_EVERY = 3.1 -- seconds of sim time between hops
local COMBO = { "light", "light", "heavy" }
local REST_AFTER_COMBO = 0.7 -- seconds, so each combo reads on its own

function Demo.new()
  return setmetatable({ next_jump = JUMP_EVERY, combo_step = 1, rest_until = 0 }, Demo)
end

local function nearest(arena)
  local p, best, best_dist = arena.player, nil, math.huge
  for _, d in ipairs(arena.dummies) do
    local dist = math.abs(d.x - p.x)
    if dist < best_dist then
      best, best_dist = d, dist
    end
  end
  return best, best_dist
end

local function bunched(arena)
  local p, r, count = arena.player, arena.config.arena.blast_radius, 0
  for _, d in ipairs(arena.dummies) do
    if math.abs(d.x - p.x) <= r * 0.6 then
      count = count + 1
    end
  end
  return count >= 2
end

function Demo:controls(arena)
  local controls = {}
  local p = arena.player
  local target, dist = nearest(arena)
  if not target then
    return controls
  end

  local a = arena.config.arena
  local side = target.x > p.x and 1 or -1
  if dist > a.attack_range * 0.8 then
    controls[side > 0 and "right" or "left"] = true
  elseif p.facing ~= side then
    -- Tap toward the dummy to turn around; movement is negligible.
    controls[side > 0 and "right" or "left"] = true
  elseif p.on_ground and p.cooldown == 0 and arena.sim_time >= self.rest_until then
    if p.blast_cooldown == 0 and bunched(arena) then
      controls.blast = true
      self.rest_until = arena.sim_time + REST_AFTER_COMBO
    else
      controls[COMBO[self.combo_step]] = true
      if self.combo_step == #COMBO then
        self.rest_until = arena.sim_time + REST_AFTER_COMBO
      end
      self.combo_step = self.combo_step % #COMBO + 1
    end
  end

  if arena.sim_time >= self.next_jump then
    controls.jump = true
    self.next_jump = arena.sim_time + JUMP_EVERY
  end
  return controls
end

return Demo
