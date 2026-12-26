--- The sandbox: a player, a few training dummies and a floor.
--
-- This is a deliberately tiny brawler whose only job is to give the
-- toolkit something to react to. Gameplay code reports events (jumped,
-- landed, hit a dummy, set off a blast) through Feel presets and never
-- touches shake, scale or flash values itself.
--
-- Controls (one table per update):
--   left, right   held
--   jump, light, heavy, blast   pressed this frame (edges)

local Check = require("core.check")
local Config = require("core.config")
local Feel = require("core.feel")
local Rng = require("core.rng")

local Arena = {}
Arena.__index = Arena

local ACTIONS = { "jump", "light", "heavy", "blast" }
local NO_INPUT = {}

local function approach(value, target, step)
  if value < target then
    return math.min(value + step, target)
  end
  return math.max(value - step, target)
end

--- options: seed (number), config (from Config.default), presets (table)
function Arena.new(options)
  options = options or {}
  local config = Config.validate(options.config or Config.default())
  local rng = Rng.new(options.seed or 1)
  local feel = Feel.new(config, rng, options.presets)
  local a = config.arena

  local arena = setmetatable({
    config = config,
    feel = feel,
    time = 0, -- real time, including hit-stop
    sim_time = 0, -- time the simulation actually ran
    buffered = {},
    blast_left = 0,
    blast_x = 0,
    hits = 0,
    player = {
      x = a.wall + a.width * 0.2,
      y = a.floor,
      vx = 0,
      vy = 0,
      on_ground = true,
      facing = 1,
      cooldown = 0,
      blast_cooldown = 0,
      swing_left = 0,
      swing_kind = nil,
      body = feel:new_body(),
    },
    dummies = {},
  }, Arena)

  -- Dummies spread over the right half, nudged a little by the seed.
  local left, right = a.width * 0.5, a.width - a.wall - a.dummy.w
  for i = 1, a.dummy_count do
    local t = a.dummy_count == 1 and 0.5 or (i - 1) / (a.dummy_count - 1)
    local x = left + (right - left) * t + rng:range(-12, 12)
    x = arena:clamp_x(x, a.dummy.w)
    arena.dummies[i] = { x = x, home = x, y = a.floor, hits = 0, idle = 0, body = feel:new_body() }
  end
  return arena
end

function Arena:clamp_x(x, width)
  local a = self.config.arena
  return Check.clamp(x, a.wall + width / 2, a.width - a.wall - width / 2)
end

--- Advance by real time dt.
function Arena:update(dt, controls)
  Check.non_negative("dt", dt)
  controls = controls or NO_INPUT
  self.time = self.time + dt
  self:buffer(dt, controls)

  local sim_dt = self.feel:update(dt)
  if sim_dt <= 0 then
    return
  end
  self.sim_time = self.sim_time + sim_dt
  self:step(sim_dt, controls)
end

--- Input buffering: a press is remembered for a short window and used as
-- soon as it can be (time resumes after hit-stop, a cooldown ends, the
-- player lands). Without this, mashing attack during a freeze eats inputs,
-- and the game feels unresponsive exactly when it should feel best.
function Arena:buffer(dt, controls)
  local window = self.config.arena.input_buffer
  for _, action in ipairs(ACTIONS) do
    local age = self.buffered[action]
    if age then
      age = age + dt
      self.buffered[action] = age <= window and age or nil
    end
    if controls[action] then
      self.buffered[action] = 0
    end
  end
end

function Arena:take(action)
  if self.buffered[action] then
    self.buffered[action] = nil
    return true
  end
  return false
end

function Arena:step(dt, controls)
  local a, p = self.config.arena, self.player
  p.cooldown = math.max(0, p.cooldown - dt)
  p.blast_cooldown = math.max(0, p.blast_cooldown - dt)
  p.swing_left = math.max(0, p.swing_left - dt)
  self.blast_left = math.max(0, self.blast_left - dt)

  local dir = (controls.right and 1 or 0) - (controls.left and 1 or 0)
  if dir ~= 0 then
    p.facing = dir
  end
  p.vx = approach(p.vx, dir * a.move_speed, a.accel * dt)

  if p.on_ground and self:take("jump") then
    p.vy = -a.jump_speed
    p.on_ground = false
    self.feel:play("jump", p.body)
  end
  if not p.on_ground then
    p.vy = p.vy + a.gravity * dt
  end
  p.x = self:clamp_x(p.x + p.vx * dt, a.player.w)
  p.y = p.y + p.vy * dt
  if p.y >= a.floor then
    p.y, p.vy = a.floor, 0
    if not p.on_ground then
      p.on_ground = true
      self.feel:play("land", p.body)
    end
  end

  if p.blast_cooldown == 0 and self:take("blast") then
    self:blast()
  elseif p.cooldown == 0 then
    if self:take("heavy") then
      self:attack("heavy_hit")
    elseif self:take("light") then
      self:attack("light_hit")
    end
  end

  p.body:update(dt)
  for _, d in ipairs(self.dummies) do
    local mx = d.body:update(dt)
    d.x = self:clamp_x(d.x + mx, a.dummy.w)
    self:return_home(d, dt)
  end
end

--- After a while untouched, a dummy shuffles back to where it started, so
-- the sandbox never ends up with everything piled against one wall.
function Arena:return_home(d, dt)
  local a = self.config.arena
  if d.body.knockback:active() then
    d.idle = 0
    return
  end
  d.idle = d.idle + dt
  if d.idle >= a.dummy_return_delay then
    d.x = approach(d.x, d.home, a.dummy_return_speed * dt)
  end
end

--- Dummies whose center is within reach in front of the player and who
-- overlap vertically. Jumping over a dummy and swinging misses it.
function Arena:in_reach()
  local a, p = self.config.arena, self.player
  local found = {}
  for _, d in ipairs(self.dummies) do
    local ahead = (d.x - p.x) * p.facing
    local reach = a.attack_range + a.dummy.w / 2
    local overlap = (p.y - a.player.h) < d.y and (d.y - a.dummy.h) < p.y
    if ahead >= 0 and ahead <= reach and overlap then
      found[#found + 1] = d
    end
  end
  return found
end

function Arena:attack(kind)
  local a, p = self.config.arena, self.player
  p.cooldown = a.attack_cooldown
  p.swing_left = a.swing_time
  p.swing_kind = kind
  self.feel:play("swing", p.body)
  for _, d in ipairs(self:in_reach()) do
    d.hits = d.hits + 1
    d.idle = 0
    self.hits = self.hits + 1
    self.feel:play(kind, d.body, p.facing, 0)
  end
end

--- Radial blast around the player: everything in range flies outward.
function Arena:blast()
  local a, p = self.config.arena, self.player
  p.blast_cooldown = a.blast_cooldown
  self.blast_left = a.blast_time
  self.blast_x = p.x
  local hit_any = false
  for _, d in ipairs(self.dummies) do
    local offset = d.x - p.x
    if math.abs(offset) <= a.blast_radius then
      local dir = offset == 0 and p.facing or (offset > 0 and 1 or -1)
      d.hits = d.hits + 1
      d.idle = 0
      self.hits = self.hits + 1
      hit_any = true
      self.feel:play("explosion", d.body, dir, 0)
    end
  end
  if not hit_any then
    self.feel:play("explosion")
  end
end

return Arena
