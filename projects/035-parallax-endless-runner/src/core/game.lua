--- One run: fixed-step simulation of the runner, the speed ramp and the
-- course. World x is distance run; the runner occupies
-- [distance, distance + player_width].

local Config = require("core.config")
local Course = require("core.course")
local Ramp = require("core.ramp")
local Rng = require("core.rng")
local Runner = require("core.runner")

local Game = {}
Game.__index = Game

local PIXELS_PER_METER = 40
local NO_CONTROLS = {}

function Game.new(seed, overrides)
  local config = Config.build(overrides)
  local ramp = Ramp.new(config.start_speed, config.max_speed, config.ramp_time)
  local game = setmetatable({
    config = config,
    ramp = ramp,
    course = Course.new(config, ramp, Rng.new(seed)),
    runner = Runner.new(config),
    state = "running", -- or "crashed"
    steps = 0,
    time = 0,
    distance = 0,
    speed = ramp:speed(0),
    run_distance = 0, -- what counts for the score; stops at the crash
    accumulator = 0,
    jump_queued = false,
    previous = { distance = 0, y = 0, time = 0 },
  }, Game)
  game:update_course()
  return game
end

function Game:meters()
  return math.floor(self.run_distance / PIXELS_PER_METER)
end

--- The obstacle overlapping the runner, or nil. Touching edges don't count.
function Game:hit_obstacle()
  local left, right = self.distance, self.distance + self.config.player_width
  local feet, head = self.runner.y, self.runner.y + self.runner:height()
  for _, obstacle in ipairs(self.course.obstacles) do
    if obstacle.x >= right then
      return nil -- sorted: the rest are farther away
    end
    local kind = obstacle.kind
    if obstacle.x + kind.width > left and kind.bottom < head and kind.bottom + kind.height > feet then
      return obstacle
    end
  end
  return nil
end

function Game:update_course()
  local c = self.config
  self.course:extend(self.distance - c.player_x + c.view_width)
  self.course:prune(self.distance - c.player_x)
end

function Game:step(controls)
  local dt = self.config.step
  local previous = self.previous
  previous.distance, previous.y, previous.time = self.distance, self.runner.y, self.time

  self.steps = self.steps + 1
  self.time = self.steps * dt -- multiplied, not summed: no rounding drift
  if self.state == "running" then
    self.speed = self.ramp:speed(self.time)
    self.distance = self.ramp:distance(self.time)
    self.run_distance = self.distance
    self.runner:step(controls, dt)
    if self:hit_obstacle() then
      self.state = "crashed"
    end
  else
    -- The world coasts to a stop: exact integral of speed * e^(-drag * t).
    local decay = math.exp(-self.config.crash_drag * dt)
    self.distance = self.distance + self.speed * (1 - decay) / self.config.crash_drag
    self.speed = self.speed * decay
    self.runner:step(NO_CONTROLS, dt)
  end
  self:update_course()
end

--- Advances by one rendered frame. A jump press is an edge, so it is queued
-- until a step consumes it: at 240 FPS some frames run no step at all, and
-- when a slow frame runs several, only the first may jump.
function Game:update(frame_dt, controls)
  if not (frame_dt >= 0) then
    error("frame_dt must be >= 0", 2)
  end
  self.jump_queued = self.jump_queued or controls.jump_pressed == true
  self.accumulator = self.accumulator + math.min(frame_dt, self.config.max_frame)
  while self.accumulator >= self.config.step do
    self.accumulator = self.accumulator - self.config.step
    self:step({ jump_pressed = self.jump_queued, jump = controls.jump, duck = controls.duck })
    self.jump_queued = false
  end
end

--- Distance, height and time blended between the last two steps, for drawing.
function Game:view()
  local alpha = self.accumulator / self.config.step
  local p = self.previous
  return p.distance + (self.distance - p.distance) * alpha,
    p.y + (self.runner.y - p.y) * alpha,
    p.time + (self.time - p.time) * alpha
end

return Game
