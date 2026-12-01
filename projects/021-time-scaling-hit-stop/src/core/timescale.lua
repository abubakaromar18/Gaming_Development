--- A tree of game clocks with hit-stop, slow motion and pause.
--
-- Every clock turns its parent's dt into its own dt:
--
--   real ─┬─ ui                     never paused, never slowed
--         └─ game      (pause)      menus stop everything below
--              └─ combat (hit-stop) the whole fight freezes on a kill
--                   ├─ world  (bullet time 0.25x) ─ enemy#N (local hit-stop)
--                   └─ player (bullet time 0.6x, attacker hit-stop)
--
-- Because scaling compounds down the tree, an effect lands exactly where it
-- is applied: hit-stop on `combat` freezes fighters but not screen shake on
-- `game`, pause on `game` freezes all of it but not the blinking "PAUSED"
-- on `ui`.
--
-- Modifiers on a clock (hit-stop, slow motion) measure their own lifetimes in
-- the *parent's* time. That is what makes hit-stop terminate: if a 0.1 s
-- freeze were counted in the clock it freezes, it would never run out. It
-- also means pausing an ancestor pauses the countdowns of everything below.

local TimeScale = {}
TimeScale.__index = TimeScale

local EPSILON = 1e-9

local function check_number(value, what, min)
  if type(value) ~= "number" or value ~= value or value < min or value == math.huge then
    error(what .. " must be a finite number >= " .. min, 3)
  end
end

-- Smoothstep easing for ramps, and its antiderivative, so a ramp's average
-- factor over a frame is exact however long the frame is.
local function smooth(x)
  return x * x * (3 - 2 * x)
end

local function smooth_integral(x)
  return x * x * x - 0.5 * x * x * x * x
end

-- Average of smooth(level) while level moves linearly from a to b.
local function smooth_average(a, b)
  if math.abs(b - a) < EPSILON then
    return smooth(a)
  end
  return (smooth_integral(b) - smooth_integral(a)) / (b - a)
end

----------------------------------------------------------------------------
-- Slow motion: ramp in, hold, ramp out. `level` goes 0 -> 1 -> 0 linearly in
-- parent time; the factor is 1 + (target - 1) * smooth(level).
----------------------------------------------------------------------------

local Slowmo = {}
Slowmo.__index = Slowmo

function Slowmo:factor()
  return 1 + (self.target - 1) * smooth(self.level)
end

--- Ends the hold: ramps out from wherever the envelope is now, so releasing
-- halfway through the ramp-in eases back without a jump.
function Slowmo:release()
  if self.phase == "in" or self.phase == "hold" then
    self.phase = "out"
  end
end

--- Removes the effect immediately (no ramp out).
function Slowmo:cancel()
  self.phase = "done"
  self.level = 0
end

function Slowmo:active()
  return self.phase ~= "done"
end

-- Advances the envelope by dt and returns the integral of the factor over
-- that time, walking through phase boundaries that fall inside the frame.
function Slowmo:advance(dt)
  local integral, left = 0, dt
  local s = self.target
  while left > 0 and self.phase ~= "done" do
    if self.phase == "in" then
      local span = (1 - self.level) * self.ramp_in
      local t = math.min(left, span)
      local from = self.level
      self.level = span > 0 and math.min(1, from + t / self.ramp_in) or 1
      integral = integral + t * (1 + (s - 1) * smooth_average(from, self.level))
      left = left - t
      if t >= span then
        self.phase = "hold"
        self.held = 0
      end
    elseif self.phase == "hold" then
      local t = left
      if self.hold then
        t = math.min(left, self.hold - self.held)
      end
      self.held = self.held + t
      integral = integral + t * s
      left = left - t
      if self.hold and self.held >= self.hold - EPSILON then
        self.phase = "out"
      end
    else -- "out"
      local span = self.level * self.ramp_out
      local t = math.min(left, span)
      local from = self.level
      self.level = span > 0 and math.max(0, from - t / self.ramp_out) or 0
      integral = integral + t * (1 + (s - 1) * smooth_average(self.level, from))
      left = left - t
      if t >= span then
        self.phase = "done"
        self.level = 0
      end
    end
  end
  return integral + left -- time after the effect ended runs at 1x
end

----------------------------------------------------------------------------
-- Clock tree
----------------------------------------------------------------------------

local function new_clock(name, parent)
  return {
    name = name,
    parent = parent,
    depth = parent and parent.depth + 1 or 0,
    base = 1, -- user speed setting, e.g. 0.75x accessibility mode
    pauses = {}, -- reason -> true; the clock is paused while any is held
    pause_count = 0,
    hitstop = nil, -- { remaining, scale }
    slowmos = {},
    dt = 0,
    time = 0,
    scale = 1, -- instantaneous effective scale (product down the tree)
  }
end

function TimeScale.new()
  local real = new_clock("real", nil)
  return setmetatable({ clocks = { real = real }, order = { real } }, TimeScale)
end

function TimeScale:get(name)
  local clock = self.clocks[name]
  if not clock then
    error("unknown clock '" .. tostring(name) .. "'", 3)
  end
  return clock
end

--- Adds a clock under `parent` (default "real"). Parents always precede
-- children in `order`, so one pass per frame updates the tree top-down.
function TimeScale:add(name, parent)
  if type(name) ~= "string" or name == "" then
    error("clock name must be a non-empty string", 2)
  end
  if self.clocks[name] then
    error("clock '" .. name .. "' already exists", 2)
  end
  local clock = new_clock(name, self:get(parent or "real"))
  self.clocks[name] = clock
  self.order[#self.order + 1] = clock
  return name
end

--- Removes a clock and all of its descendants (an enemy dies, its clock goes).
function TimeScale:remove(name)
  local clock = self:get(name)
  if clock == self.clocks.real then
    error("the real clock cannot be removed", 2)
  end
  local kept = {}
  for _, c in ipairs(self.order) do
    local doomed = false
    local walk = c
    while walk do
      if walk == clock then
        doomed = true
        break
      end
      walk = walk.parent
    end
    if doomed then
      self.clocks[c.name] = nil
    else
      kept[#kept + 1] = c
    end
  end
  self.order = kept
end

function TimeScale:has(name)
  return self.clocks[name] ~= nil
end

--- Clock names in depth-first tree order, with their depth (for debug
-- overlays: each clock is listed directly under its parent).
function TimeScale:list()
  local children = {}
  for _, c in ipairs(self.order) do
    if c.parent then
      local siblings = children[c.parent] or {}
      siblings[#siblings + 1] = c
      children[c.parent] = siblings
    end
  end
  local out = {}
  local function visit(c)
    out[#out + 1] = { name = c.name, depth = c.depth }
    for _, child in ipairs(children[c] or {}) do
      visit(child)
    end
  end
  visit(self.clocks.real)
  return out
end

--- A read-only summary of one clock, for HUDs and debug overlays.
function TimeScale:status(name)
  local clock = self:get(name)
  return {
    scale = clock.scale,
    dt = clock.dt,
    time = clock.time,
    paused = clock.pause_count > 0,
    hitstop = clock.hitstop and clock.hitstop.remaining or 0,
    slowmos = #clock.slowmos,
  }
end

function TimeScale:dt(name)
  return self:get(name).dt
end

function TimeScale:time(name)
  return self:get(name).time
end

function TimeScale:scale(name)
  return self:get(name).scale
end

function TimeScale:set_base(name, scale)
  check_number(scale, "base scale", 0)
  self:get(name).base = scale
end

----------------------------------------------------------------------------
-- Effects
----------------------------------------------------------------------------

--- Freezes a clock for `duration` seconds of its parent's time. Overlapping
-- requests extend the freeze to the longer of the two instead of adding up,
-- so a multi-hit attack doesn't stack into a half-second stall. `scale`
-- (default 0) allows a "near freeze" that still creeps forward.
-- Returns the remaining freeze time.
function TimeScale:hitstop(name, duration, scale)
  check_number(duration, "hit-stop duration", 0)
  scale = scale or 0
  check_number(scale, "hit-stop scale", 0)
  local clock = self:get(name)
  local current = clock.hitstop
  if current then
    current.remaining = math.max(current.remaining, duration)
    current.scale = math.min(current.scale, scale)
  elseif duration > 0 then
    clock.hitstop = { remaining = duration, scale = scale }
  end
  return clock.hitstop and clock.hitstop.remaining or 0
end

function TimeScale:hitstop_remaining(name)
  local hs = self:get(name).hitstop
  return hs and hs.remaining or 0
end

--- Starts slow motion on a clock. opts: ramp_in, ramp_out (seconds, default
-- 0) and hold (seconds; nil = until released). Several slow-motions on one
-- clock don't multiply: the strongest (lowest factor) wins, so stacking two
-- 0.5x effects stays 0.5x rather than surprising anyone with 0.25x.
-- Returns a handle with :release(), :cancel() and :active().
function TimeScale:slowmo(name, target, opts)
  check_number(target, "slow-motion scale", 0)
  if target > 1 then
    error("slow-motion scale must be <= 1 (use set_base to speed a clock up)", 2)
  end
  opts = opts or {}
  local ramp_in, ramp_out = opts.ramp_in or 0, opts.ramp_out or 0
  check_number(ramp_in, "ramp_in", 0)
  check_number(ramp_out, "ramp_out", 0)
  if opts.hold ~= nil then
    check_number(opts.hold, "hold", 0)
  end
  local clock = self:get(name)
  local effect = setmetatable({
    target = target,
    ramp_in = ramp_in,
    ramp_out = ramp_out,
    hold = opts.hold,
    held = 0,
    level = ramp_in > 0 and 0 or 1,
    phase = ramp_in > 0 and "in" or "hold",
  }, Slowmo)
  clock.slowmos[#clock.slowmos + 1] = effect
  return effect
end

--- Pauses a clock for a reason ("menu", "focus", ...). It stays paused until
-- every reason is resumed, so losing window focus while the pause menu is
-- open doesn't unpause the game when focus returns.
function TimeScale:pause(name, reason)
  local clock = self:get(name)
  reason = reason or "default"
  if not clock.pauses[reason] then
    clock.pauses[reason] = true
    clock.pause_count = clock.pause_count + 1
  end
end

--- Releases one pause reason. Returns true if the clock is now running.
function TimeScale:resume(name, reason)
  local clock = self:get(name)
  reason = reason or "default"
  if clock.pauses[reason] then
    clock.pauses[reason] = nil
    clock.pause_count = clock.pause_count - 1
  end
  return clock.pause_count == 0
end

--- True if this clock or any ancestor is paused.
function TimeScale:paused(name)
  local clock = self:get(name)
  while clock do
    if clock.pause_count > 0 then
      return true
    end
    clock = clock.parent
  end
  return false
end

----------------------------------------------------------------------------
-- Per-frame update
----------------------------------------------------------------------------

-- Advances one clock's effects by the parent's dt and returns this clock's
-- dt. Hit-stop is split out exactly (the frozen part of the frame runs at
-- the hit-stop scale), so a 0.1 s freeze costs 0.1 s at any frame rate.
local function step_clock(clock, parent_dt)
  if clock.pause_count > 0 then
    return 0 -- a paused clock's effects are frozen with it
  end
  local frozen, frozen_scale = 0, 0
  local hs = clock.hitstop
  if hs then
    frozen = math.min(hs.remaining, parent_dt)
    frozen_scale = hs.scale
    hs.remaining = hs.remaining - frozen
    if hs.remaining <= EPSILON then
      clock.hitstop = nil
    end
  end
  -- Strongest slow-motion wins; each reports its exact average for the frame.
  local slow = 1
  local kept = {}
  for _, effect in ipairs(clock.slowmos) do
    if parent_dt > 0 then
      slow = math.min(slow, effect:advance(parent_dt) / parent_dt)
    else
      slow = math.min(slow, effect:factor())
    end
    if effect:active() then
      kept[#kept + 1] = effect
    end
  end
  clock.slowmos = kept
  return clock.base * ((parent_dt - frozen) * slow + frozen * frozen_scale)
end

local function instant_scale(clock)
  if clock.pause_count > 0 then
    return 0
  end
  if clock.hitstop then
    return clock.base * clock.hitstop.scale
  end
  local slow = 1
  for _, effect in ipairs(clock.slowmos) do
    slow = math.min(slow, effect:factor())
  end
  return clock.base * slow
end

--- Advances every clock by one frame of real time.
function TimeScale:update(real_dt)
  check_number(real_dt, "dt", 0)
  for _, clock in ipairs(self.order) do
    local parent = clock.parent
    if parent then
      clock.dt = step_clock(clock, parent.dt)
      clock.scale = parent.scale * instant_scale(clock)
    else
      clock.dt = clock.pause_count > 0 and 0 or real_dt * clock.base
      clock.scale = instant_scale(clock)
    end
    clock.time = clock.time + clock.dt
  end
end

return TimeScale
