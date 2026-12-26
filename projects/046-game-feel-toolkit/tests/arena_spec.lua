local Arena = require("core.arena")
local Config = require("core.config")
local Demo = require("core.demo")
local Presets = require("core.presets")

local STEP = 1 / 120

local function steps(arena, n, controls)
  for _ = 1, n do
    arena:update(STEP, controls)
  end
end

--- Put the player right next to the first dummy, facing it, and let the
-- springs and timers from setup settle.
local function face_first_dummy(arena)
  local d = arena.dummies[1]
  arena.player.x = d.x - 60
  arena.player.facing = 1
  return d
end

describe("arena", function()
  it("stretches on jump and squashes on landing", function()
    local arena = Arena.new({ seed = 1 })
    arena:update(STEP, { jump = true })
    local _, sy = arena.player.body.squash:scale()
    assert.is_true(sy > 1.2, "jump stretch " .. sy)

    local landed_squash
    for _ = 1, 240 do
      local was_air = not arena.player.on_ground
      arena:update(STEP)
      if was_air and arena.player.on_ground then
        landed_squash = select(2, arena.player.body.squash:scale())
        break
      end
    end
    assert.is_not_nil(landed_squash)
    assert.is_true(landed_squash < 0.8, "landing squash " .. landed_squash)
    assert.is_true(arena.feel.shake.trauma > 0)
  end)

  it("hits a dummy in front and knocks it back the preset distance", function()
    local arena = Arena.new({ seed = 2 })
    local d = face_first_dummy(arena)
    local start = d.x
    arena:update(STEP, { light = true })
    assert.are.equal(1, d.hits)
    assert.are.equal(1, d.body.flash:amount())
    steps(arena, 120)
    assert.is_near(start + Presets.DEFAULT.light_hit.knockback.distance, d.x, 1e-6)
  end)

  it("misses a dummy behind the player", function()
    local arena = Arena.new({ seed = 2 })
    local d = face_first_dummy(arena)
    arena.player.facing = -1
    arena:update(STEP, { light = true })
    assert.are.equal(0, d.hits)
    assert.are.equal(0, arena.hits)
  end)

  it("misses a dummy the player is jumping over", function()
    local arena = Arena.new({ seed = 2 })
    local d = face_first_dummy(arena)
    arena.player.y = d.y - arena.config.arena.dummy.h - 5
    arena.player.on_ground = false
    arena:update(STEP, { light = true })
    assert.are.equal(0, d.hits)
  end)

  it("freezes the world during hit-stop but not the clock", function()
    local arena = Arena.new({ seed = 3 })
    face_first_dummy(arena)
    arena:update(STEP, { heavy = true })
    local x = arena.player.x
    local sim = arena.sim_time
    steps(arena, 6, { right = true })
    assert.are.equal(x, arena.player.x)
    assert.are.equal(sim, arena.sim_time)
    assert.is_near(7 * STEP, arena.time, 1e-12)
  end)

  it("buffers a press made during hit-stop and plays it when time resumes", function()
    local arena = Arena.new({ seed = 3 })
    face_first_dummy(arena)
    arena:update(STEP, { light = true })
    assert.is_true(arena.feel:frozen())
    arena:update(STEP, { jump = true })
    assert.is_true(arena.player.on_ground)
    steps(arena, 6)
    assert.is_false(arena.player.on_ground)
  end)

  it("buffers an attack pressed just before the cooldown ends", function()
    local arena = Arena.new({ seed = 3 })
    local d = face_first_dummy(arena)
    arena:update(STEP, { light = true })
    while arena.feel:frozen() do
      arena:update(STEP)
    end
    -- Press 0.1 s early, inside the 0.15 s buffer window.
    local early = arena.config.arena.attack_cooldown - 0.1
    steps(arena, math.floor(early / STEP))
    arena:update(STEP, { light = true })
    steps(arena, 30)
    assert.are.equal(2, d.hits)
  end)

  it("drops a buffered press once it is too old", function()
    local config = Config.default()
    config.arena.input_buffer = 0.02
    local arena = Arena.new({ seed = 3, config = config })
    local d = face_first_dummy(arena)
    arena:update(STEP, { light = true })
    arena:update(STEP, { light = true })
    steps(arena, 60)
    assert.are.equal(1, d.hits)
  end)

  it("blasts every nearby dummy away from the player", function()
    local arena = Arena.new({ seed = 4 })
    local p = arena.player
    p.x = arena.dummies[2].x
    local before = {}
    for i, d in ipairs(arena.dummies) do
      before[i] = d.x
    end
    arena:update(STEP, { blast = true })
    steps(arena, 120)
    assert.is_true(arena.hits >= 2)
    for i, d in ipairs(arena.dummies) do
      if math.abs(before[i] - p.x) <= arena.config.arena.blast_radius and before[i] ~= p.x then
        local away = (d.x - before[i]) * (before[i] - p.x)
        assert.is_true(away > 0, "dummy " .. i .. " did not fly away")
      end
    end
  end)

  it("still shakes when a blast hits nothing", function()
    local arena = Arena.new({ seed = 4 })
    arena.player.x = arena.config.arena.wall + 30
    for _, d in ipairs(arena.dummies) do
      d.x = arena.config.arena.width - 60
    end
    arena:update(STEP, { blast = true })
    assert.are.equal(0, arena.hits)
    assert.are.equal(1, arena.feel.shake.trauma)
  end)

  it("keeps everyone inside the walls, even when knocked into them", function()
    local arena = Arena.new({ seed = 5 })
    local a = arena.config.arena
    local d = arena.dummies[#arena.dummies]
    arena.player.x = d.x - 40
    for _ = 1, 10 do
      arena:update(STEP, { heavy = true })
      steps(arena, 40)
    end
    assert.is_true(d.x <= a.width - a.wall - a.dummy.w / 2)
    steps(arena, 200, { left = true })
    assert.is_true(arena.player.x >= a.wall + a.player.w / 2)
  end)

  it("feels identical with juice off, gameplay-wise, except for knockback", function()
    local arena = Arena.new({ seed = 6 })
    arena.feel:set_all(false)
    local d = face_first_dummy(arena)
    local start = d.x
    arena:update(STEP, { heavy = true })
    steps(arena, 60)
    assert.are.equal(1, d.hits)
    assert.are.equal(start, d.x)
    assert.are.equal(arena.time, arena.sim_time)
  end)

  it("walks a knocked-back dummy home once it has been left alone", function()
    local arena = Arena.new({ seed = 7 })
    local d = face_first_dummy(arena)
    arena:update(STEP, { heavy = true })
    steps(arena, 60)
    local pushed = d.x
    assert.is_true(pushed > d.home + 50)
    steps(arena, 120 * 4)
    assert.is_near(d.home, d.x, 1e-9)
  end)

  it("rejects an arena too narrow for its cast", function()
    local config = Config.default()
    config.arena.width = 200
    assert.has_error(function()
      Arena.new({ config = config })
    end)
  end)
end)

describe("demo autopilot", function()
  local function play(seed, seconds)
    local arena = Arena.new({ seed = seed })
    local demo = Demo.new()
    for _ = 1, seconds * 120 do
      arena:update(STEP, demo:controls(arena))
    end
    return arena
  end

  it("uses every kind of event over a minute of play", function()
    local arena = play(11, 60)
    assert.is_true(arena.hits > 30, "only " .. arena.hits .. " hits")
    assert.is_true(arena.time > arena.sim_time, "no hit-stop happened")
  end)

  it("replays exactly from the same seed", function()
    local a, b = play(21, 20), play(21, 20)
    assert.are.equal(a.hits, b.hits)
    assert.are.equal(a.player.x, b.player.x)
    assert.are.equal(a.feel.shake.trauma, b.feel.shake.trauma)
    for i = 1, #a.dummies do
      assert.are.equal(a.dummies[i].x, b.dummies[i].x)
    end
    assert.are.same({ a.feel:camera() }, { b.feel:camera() })
  end)

  it("keeps every body inside the arena across many seeds", function()
    for seed = 1, 10 do
      local arena = play(seed, 15)
      local a = arena.config.arena
      for _, d in ipairs(arena.dummies) do
        assert.is_true(d.x >= a.wall + a.dummy.w / 2 - 1e-9 and d.x <= a.width - a.wall - a.dummy.w / 2 + 1e-9)
      end
      assert.is_true(arena.player.y <= a.floor)
    end
  end)
end)
