local TimeScale = require("core.timescale")
local Timers = require("core.timers")

local function setup()
  local ts = TimeScale.new()
  ts:add("ui")
  ts:add("game")
  ts:add("world", "game")
  return ts, Timers.new(ts)
end

local function step(ts, timers, dt, frames)
  for _ = 1, frames or 1 do
    ts:update(dt)
    timers:update()
  end
end

describe("timers", function()
  it("fires once after its delay in clock time", function()
    local ts, timers = setup()
    local fired = 0
    timers:after("world", 0.5, function() fired = fired + 1 end)
    step(ts, timers, 0.1, 4)
    assert.equals(0, fired)
    step(ts, timers, 0.1)
    assert.equals(1, fired)
    step(ts, timers, 0.1, 10)
    assert.equals(1, fired)
    assert.equals(0, timers:count())
  end)

  it("takes longer in real time on a slowed clock", function()
    local ts, timers = setup()
    local fired = false
    timers:after("world", 0.5, function() fired = true end)
    ts:slowmo("world", 0.5)
    step(ts, timers, 0.1, 9)
    assert.is_false(fired)
    step(ts, timers, 0.1)
    assert.is_true(fired)
  end)

  for _, fps in ipairs({ 30, 60, 144 }) do
    it("repeats floor(t / interval) times at " .. fps .. " FPS", function()
      local ts, timers = setup()
      local fired = 0
      timers:every("world", 0.1, function() fired = fired + 1 end)
      step(ts, timers, 1 / fps, fps * 2)
      assert.equals(20, fired)
    end)
  end

  it("fires several times in one long frame", function()
    local ts, timers = setup()
    local fired = 0
    timers:every("world", 0.1, function() fired = fired + 1 end)
    step(ts, timers, 0.35)
    assert.equals(3, fired)
  end)

  it("stops after `count` repeats", function()
    local ts, timers = setup()
    local fired = 0
    timers:every("world", 0.1, function() fired = fired + 1 end, 3)
    step(ts, timers, 0.1, 10)
    assert.equals(3, fired)
    assert.equals(0, timers:count())
  end)

  it("waits out a pause while a ui-clock timer keeps going", function()
    local ts, timers = setup()
    local world_fired, ui_fired = 0, 0
    timers:every("world", 0.1, function() world_fired = world_fired + 1 end)
    timers:every("ui", 0.1, function() ui_fired = ui_fired + 1 end)
    ts:pause("game", "menu")
    step(ts, timers, 0.1, 5)
    assert.equals(0, world_fired)
    assert.equals(5, ui_fired)
    ts:resume("game", "menu")
    step(ts, timers, 0.1, 2)
    assert.equals(2, world_fired)
  end)

  it("never fires a zero-delay timer on a frozen clock", function()
    local ts, timers = setup()
    local fired = false
    ts:pause("game")
    timers:after("world", 0, function() fired = true end)
    step(ts, timers, 0.1, 3)
    assert.is_false(fired)
    ts:resume("game")
    step(ts, timers, 0.1)
    assert.is_true(fired)
  end)

  it("is cancelled when its clock is removed", function()
    local ts, timers = setup()
    ts:add("enemy#1", "world")
    local fired = false
    timers:every("enemy#1", 0.1, function() fired = true end)
    ts:remove("enemy#1")
    step(ts, timers, 0.1, 3)
    assert.is_false(fired)
    assert.equals(0, timers:count())
  end)

  it("can be cancelled, including from its own callback", function()
    local ts, timers = setup()
    local fired = 0
    local handle = timers:every("world", 0.1, function(h)
      fired = fired + 1
      if fired == 2 then
        h:cancel()
      end
    end)
    step(ts, timers, 0.5) -- one long frame: the cancel stops the catch-up loop
    assert.equals(2, fired)
    assert.is_false(handle.active)
  end)

  it("starts timers created by a callback on the next frame", function()
    local ts, timers = setup()
    local inner = 0
    timers:after("world", 0.1, function()
      timers:every("world", 0.1, function() inner = inner + 1 end)
    end)
    step(ts, timers, 0.1)
    assert.equals(0, inner)
    step(ts, timers, 0.1)
    assert.equals(1, inner)
  end)

  it("reports remaining time", function()
    local ts, timers = setup()
    local handle = timers:after("world", 1, function() end)
    step(ts, timers, 0.25)
    assert.is_near(0.75, handle:remaining(), 1e-12)
  end)

  it("validates its arguments", function()
    local _, timers = setup()
    local noop = function() end
    assert.has_error(function() Timers.new(nil) end)
    assert.has_error(function() timers:after("nope", 1, noop) end, "unknown clock 'nope'")
    assert.has_error(function() timers:after("world", -1, noop) end)
    assert.has_error(function() timers:every("world", 0, noop) end)
    assert.has_error(function() timers:every("world", 0.1, noop, 1.5) end)
    assert.has_error(function() timers:after("world", 1, "not a function") end)
  end)
end)
