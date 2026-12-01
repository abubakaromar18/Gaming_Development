local TimeScale = require("core.timescale")

-- Runs `seconds` of real time at `fps`, ending with a partial frame if the
-- duration isn't a whole number of frames.
local function run(ts, seconds, fps)
  local dt = 1 / fps
  local left = seconds
  while left > 1e-12 do
    local step = math.min(dt, left)
    ts:update(step)
    left = left - step
  end
end

local function fight_tree()
  local ts = TimeScale.new()
  ts:add("ui")
  ts:add("game")
  ts:add("combat", "game")
  ts:add("world", "combat")
  ts:add("player", "combat")
  ts:add("enemy", "world")
  return ts
end

describe("clock tree", function()
  it("runs every clock at real time by default", function()
    local ts = fight_tree()
    run(ts, 1, 60)
    for _, name in ipairs({ "real", "ui", "game", "combat", "world", "player", "enemy" }) do
      assert.is_near(1, ts:time(name), 1e-9)
    end
  end)

  it("compounds base scales down the tree", function()
    local ts = fight_tree()
    ts:set_base("game", 0.5)
    ts:set_base("world", 0.5)
    ts:update(0.1)
    assert.is_near(0.1, ts:dt("ui"), 1e-12)
    assert.is_near(0.05, ts:dt("player"), 1e-12)
    assert.is_near(0.025, ts:dt("enemy"), 1e-12)
    assert.is_near(0.25, ts:scale("enemy"), 1e-12)
  end)

  it("lists clocks depth-first so children sit under their parent", function()
    local ts = fight_tree()
    ts:add("enemy2", "world") -- added after player, still listed under world
    local names = {}
    for _, entry in ipairs(ts:list()) do
      names[#names + 1] = entry.name .. ":" .. entry.depth
    end
    assert.same({ "real:0", "ui:1", "game:1", "combat:2", "world:3", "enemy:4", "enemy2:4", "player:3" }, names)
  end)

  it("removes a clock together with its descendants", function()
    local ts = fight_tree()
    ts:remove("world")
    assert.is_false(ts:has("world"))
    assert.is_false(ts:has("enemy"))
    assert.is_true(ts:has("player"))
    ts:update(0.1) -- the remaining tree still updates
    assert.is_near(0.1, ts:dt("player"), 1e-12)
  end)

  it("rejects bad names, duplicates, unknown parents and the real clock's removal", function()
    local ts = fight_tree()
    assert.has_error(function() ts:add("world", "game") end, "clock 'world' already exists")
    assert.has_error(function() ts:add("x", "nope") end, "unknown clock 'nope'")
    assert.has_error(function() ts:add("") end)
    assert.has_error(function() ts:remove("real") end, "the real clock cannot be removed")
    assert.has_error(function() ts:dt("ghost") end, "unknown clock 'ghost'")
  end)

  it("rejects negative, NaN and infinite dt", function()
    local ts = TimeScale.new()
    assert.has_error(function() ts:update(-0.01) end)
    assert.has_error(function() ts:update(0 / 0) end)
    assert.has_error(function() ts:update(math.huge) end)
  end)
end)

describe("hit-stop", function()
  for _, fps in ipairs({ 30, 60, 144 }) do
    it("freezes for exactly its duration at " .. fps .. " FPS", function()
      local ts = fight_tree()
      ts:hitstop("combat", 0.1)
      run(ts, 1, fps)
      assert.is_near(0.9, ts:time("combat"), 1e-9)
      assert.is_near(0.9, ts:time("enemy"), 1e-9) -- children freeze too
      assert.is_near(1.0, ts:time("game"), 1e-9) -- parents don't
      assert.is_near(1.0, ts:time("ui"), 1e-9)
    end)
  end

  it("splits a frame that ends mid-freeze", function()
    local ts = fight_tree()
    ts:hitstop("combat", 0.03)
    ts:update(0.05)
    assert.is_near(0.02, ts:dt("combat"), 1e-12)
    assert.is_near(0, ts:hitstop_remaining("combat"), 1e-12)
  end)

  it("counts down in parent time, so it ends even though its clock is frozen", function()
    local ts = fight_tree()
    ts:hitstop("player", 0.05)
    ts:update(1 / 60)
    ts:update(1 / 60)
    assert.equals(0, ts:dt("player"))
    ts:update(1 / 60)
    ts:update(1 / 60)
    assert.is_true(ts:dt("player") > 0)
  end)

  it("extends overlapping requests to the longer one instead of adding them", function()
    local ts = fight_tree()
    ts:hitstop("combat", 0.1)
    ts:update(0.05)
    assert.is_near(0.08, ts:hitstop("combat", 0.08), 1e-12) -- longer than the 0.05 left
    assert.is_near(0.08, ts:hitstop("combat", 0.02), 1e-12) -- shorter: no change
  end)

  it("supports a near-freeze scale that still creeps forward", function()
    local ts = fight_tree()
    ts:hitstop("world", 0.1, 0.1)
    ts:update(0.05)
    assert.is_near(0.005, ts:dt("world"), 1e-12)
    assert.is_near(0.1, ts:scale("world"), 1e-12)
  end)

  it("freezes one enemy locally while the rest of the world runs", function()
    local ts = fight_tree()
    ts:add("enemy2", "world")
    ts:hitstop("enemy", 0.1)
    ts:update(0.05)
    assert.equals(0, ts:dt("enemy"))
    assert.is_near(0.05, ts:dt("enemy2"), 1e-12)
    assert.is_near(0.05, ts:dt("world"), 1e-12)
  end)

  it("rejects negative and NaN durations", function()
    local ts = fight_tree()
    assert.has_error(function() ts:hitstop("combat", -1) end)
    assert.has_error(function() ts:hitstop("combat", 0 / 0) end)
    assert.has_error(function() ts:hitstop("combat", 0.1, -0.5) end)
  end)
end)

describe("slow motion", function()
  it("holds its target scale without ramps", function()
    local ts = fight_tree()
    ts:slowmo("world", 0.25)
    ts:update(0.1)
    assert.is_near(0.025, ts:dt("world"), 1e-12)
    assert.is_near(0.025, ts:dt("enemy"), 1e-12)
    assert.is_near(0.1, ts:dt("player"), 1e-12) -- sibling unaffected
  end)

  -- Ramps use smoothstep, whose average over a full ramp is exactly 1/2, so
  -- in 0.2 / hold 0.3 / out 0.2 at 0.25x, then 0.3 s at 1x, totals
  -- 2 * 0.2 * 0.625 + 0.3 * 0.25 + 0.3 = 0.625 s of world time.
  for _, fps in ipairs({ 30, 60, 144, 1 }) do
    it("integrates ramps exactly at " .. fps .. " FPS", function()
      local ts = fight_tree()
      local effect = ts:slowmo("world", 0.25, { ramp_in = 0.2, hold = 0.3, ramp_out = 0.2 })
      run(ts, 1, fps)
      assert.is_near(0.625, ts:time("world"), 1e-9)
      assert.is_false(effect:active())
    end)
  end

  it("ramps out from wherever it is when released, without a jump", function()
    local ts = fight_tree()
    local effect = ts:slowmo("world", 0.2, { ramp_in = 0.4, ramp_out = 0.4 })
    run(ts, 0.2, 60) -- halfway in
    local before = ts:scale("world")
    effect:release()
    ts:update(1 / 60)
    local after = ts:scale("world")
    assert.is_true(before < 1 and before > 0.2)
    assert.is_true(math.abs(after - before) < 0.05)
    assert.is_true(after > before) -- heading back to 1x
    run(ts, 0.3, 60)
    assert.is_false(effect:active())
    assert.is_near(1, ts:scale("world"), 1e-12)
  end)

  it("stays on until released when it has no hold duration", function()
    local ts = fight_tree()
    local effect = ts:slowmo("world", 0.5)
    run(ts, 10, 30)
    assert.is_true(effect:active())
    effect:release()
    ts:update(0.1)
    assert.is_false(effect:active())
  end)

  it("lets the strongest of several effects win instead of multiplying", function()
    local ts = fight_tree()
    ts:slowmo("world", 0.5)
    ts:slowmo("world", 0.5)
    ts:slowmo("world", 0.8)
    ts:update(0.1)
    assert.is_near(0.05, ts:dt("world"), 1e-12)
  end)

  it("stops at once on cancel", function()
    local ts = fight_tree()
    local effect = ts:slowmo("world", 0.25, { ramp_in = 0.1, ramp_out = 1 })
    effect:cancel()
    ts:update(0.1)
    assert.is_near(0.1, ts:dt("world"), 1e-12)
  end)

  it("rejects speed-ups and bad ramps", function()
    local ts = fight_tree()
    assert.has_error(function() ts:slowmo("world", 1.5) end)
    assert.has_error(function() ts:slowmo("world", 0.5, { ramp_in = -1 }) end)
    assert.has_error(function() ts:slowmo("world", 0.5, { hold = 0 / 0 }) end)
  end)
end)

describe("pause", function()
  it("stops a clock and its descendants but not the ui clock", function()
    local ts = fight_tree()
    ts:pause("game", "menu")
    ts:update(0.1)
    assert.equals(0, ts:dt("game"))
    assert.equals(0, ts:dt("enemy"))
    assert.is_near(0.1, ts:dt("ui"), 1e-12)
    assert.is_true(ts:paused("enemy"))
    assert.is_false(ts:paused("ui"))
  end)

  it("stays paused until every reason is resumed", function()
    local ts = fight_tree()
    ts:pause("game", "menu")
    ts:pause("game", "focus")
    ts:pause("game", "menu") -- same reason twice counts once
    assert.is_false(ts:resume("game", "focus"))
    ts:update(0.1)
    assert.equals(0, ts:dt("game"))
    assert.is_true(ts:resume("game", "menu"))
    ts:update(0.1)
    assert.is_near(0.1, ts:dt("game"), 1e-12)
  end)

  it("freezes effect countdowns below it and resumes them afterwards", function()
    local ts = fight_tree()
    ts:hitstop("combat", 0.1)
    ts:update(0.04)
    ts:pause("game", "menu")
    run(ts, 5, 60)
    assert.is_near(0.06, ts:hitstop_remaining("combat"), 1e-9)
    ts:resume("game", "menu")
    run(ts, 0.1, 60)
    assert.is_near(0.04, ts:time("combat"), 1e-9)
  end)

  it("freezes a paused clock's own effects too", function()
    local ts = fight_tree()
    local effect = ts:slowmo("world", 0.5, { hold = 0.1 })
    ts:pause("world")
    run(ts, 1, 60)
    assert.is_true(effect:active())
    assert.is_true(ts:status("world").paused)
  end)
end)
