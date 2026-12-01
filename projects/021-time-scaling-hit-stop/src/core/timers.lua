--- Pause-aware timers. Every timer is bound to a clock in a TimeScale and
-- advances by that clock's dt, so "which time does this wait in?" is an
-- explicit choice at the call site:
--
--   timers:after("world", 1.5, spawn)   -- slows in bullet time, stops on pause
--   timers:every("ui", 0.5, blink)      -- keeps blinking on the pause menu
--
-- A timer whose clock is removed (its enemy died) is cancelled with it.

local Timers = {}
Timers.__index = Timers

local EPSILON = 1e-9

local Handle = {}
Handle.__index = Handle

function Handle:cancel()
  self.active = false
end

--- Seconds of clock time until the next firing.
function Handle:remaining()
  return math.max(0, self.delay - self.elapsed)
end

function Timers.new(timescale)
  if not timescale then
    error("Timers.new needs a TimeScale", 2)
  end
  return setmetatable({ ts = timescale, list = {} }, Timers)
end

local function check_fn(fn)
  if type(fn) ~= "function" then
    error("timer callback must be a function", 3)
  end
end

local function add(self, clock, delay, fn, repeats)
  if not self.ts:has(clock) then
    error("unknown clock '" .. tostring(clock) .. "'", 3)
  end
  local handle = setmetatable({
    clock = clock,
    delay = delay,
    elapsed = 0,
    fn = fn,
    repeats = repeats, -- nil = forever, otherwise firings left
    active = true,
  }, Handle)
  self.list[#self.list + 1] = handle
  return handle
end

--- Calls fn once after `delay` seconds of `clock` time.
function Timers:after(clock, delay, fn)
  if type(delay) ~= "number" or delay ~= delay or delay < 0 then
    error("delay must be a number >= 0", 2)
  end
  check_fn(fn)
  return add(self, clock, delay, fn, 1)
end

--- Calls fn(handle) every `interval` seconds of `clock` time, `count` times
-- (nil = until cancelled). Leftover time carries over, so a 0.1 s timer
-- fires exactly floor(t / 0.1) times at any frame rate, several times in one
-- long frame if it has to.
function Timers:every(clock, interval, fn, count)
  if type(interval) ~= "number" or interval ~= interval or interval <= 0 then
    error("interval must be a positive number", 2)
  end
  if count ~= nil and (type(count) ~= "number" or count < 1 or count % 1 ~= 0) then
    error("count must be a positive integer", 2)
  end
  check_fn(fn)
  return add(self, clock, interval, fn, count)
end

--- Advances all timers by their clocks' dt for this frame. Call after
-- TimeScale:update. Timers created by callbacks start counting next frame.
function Timers:update()
  local n = #self.list
  for i = 1, n do
    local timer = self.list[i]
    if timer.active and not self.ts:has(timer.clock) then
      timer.active = false
    end
    local dt = timer.active and self.ts:dt(timer.clock) or 0
    -- A frozen clock fires nothing, not even a zero-delay timer.
    if dt > 0 then
      timer.elapsed = timer.elapsed + dt
      while timer.active and timer.elapsed >= timer.delay - EPSILON do
        timer.elapsed = timer.elapsed - timer.delay
        if timer.repeats then
          timer.repeats = timer.repeats - 1
          if timer.repeats == 0 then
            timer.active = false
          end
        end
        timer.fn(timer)
      end
    end
  end
  local kept = {}
  for _, timer in ipairs(self.list) do
    if timer.active then
      kept[#kept + 1] = timer
    end
  end
  self.list = kept
end

--- Number of live timers, optionally only those on one clock.
function Timers:count(clock)
  local total = 0
  for _, timer in ipairs(self.list) do
    if timer.active and (clock == nil or timer.clock == clock) then
      total = total + 1
    end
  end
  return total
end

return Timers
