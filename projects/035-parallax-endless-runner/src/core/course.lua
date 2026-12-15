--- Endless obstacle course, authored in seconds and placed in pixels.
--
-- At 290 px/s a 300 px gap is a full second of rest; at 760 px/s it is
-- shorter than one jump. So the generator picks gaps as *time* and asks the
-- speed ramp where the runner will be by then. Every gap is at least one full
-- jump plus a reaction allowance, at whatever speed the runner arrives.
--
-- The course depends only on the seed and the ramp, never on the frame rate
-- or on what the player does.

local Config = require("core.config")

local Course = {}
Course.__index = Course

function Course.new(config, ramp, rng)
  return setmetatable({
    config = config,
    ramp = ramp,
    rng = rng,
    obstacles = {}, -- on or ahead of the screen, sorted by x
    next_time = config.first_obstacle,
  }, Course)
end

--- Weighted choice among the kinds unlocked at run time `t`.
function Course:pick_kind(t)
  local total = 0
  for _, kind in ipairs(self.config.obstacles) do
    if kind.from <= t then
      total = total + kind.weight
    end
  end
  local roll = self.rng:next() * total
  local chosen
  for _, kind in ipairs(self.config.obstacles) do
    if kind.from <= t then
      chosen = kind
      roll = roll - kind.weight
      if roll < 0 then
        break
      end
    end
  end
  return chosen
end

--- Rest, in seconds, between the end of an obstacle and the start of the next.
function Course:gap_after(t)
  local c = self.config
  local progress = self.ramp:progress(t)
  local reaction = c.reaction_easy + (c.reaction_hard - c.reaction_easy) * progress
  return Config.airtime(c) + reaction + self.rng:next() * c.gap_jitter
end

--- Generates obstacles until the course is complete up to world position `x`.
-- An obstacle's x is where its left edge meets the runner's right edge at
-- run time `next_time`.
function Course:extend(x)
  local width = self.config.player_width
  local start = self.ramp:distance(self.next_time) + width
  while start <= x do
    local kind = self:pick_kind(self.next_time)
    self.obstacles[#self.obstacles + 1] = { kind = kind, x = start }
    local cleared_at = self.ramp:time_at(start + kind.width) -- runner's left edge leaves it
    self.next_time = cleared_at + self:gap_after(cleared_at)
    start = self.ramp:distance(self.next_time) + width
  end
end

--- Forgets obstacles that end before world position `x`.
function Course:prune(x)
  while self.obstacles[1] and self.obstacles[1].x + self.obstacles[1].kind.width < x do
    table.remove(self.obstacles, 1)
  end
end

return Course
