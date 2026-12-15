local Config = require("core.config")
local Course = require("core.course")
local Ramp = require("core.ramp")
local Rng = require("core.rng")

local function new_ramp(config)
  return Ramp.new(config.start_speed, config.max_speed, config.ramp_time)
end

local function build(seed, distance)
  local config = Config.build()
  local ramp = new_ramp(config)
  local course = Course.new(config, ramp, Rng.new(seed))
  course:extend(distance)
  return course, config, ramp
end

describe("speed ramp", function()
  local ramp = Ramp.new(300, 800, 40)

  it("starts at the start speed and only ever speeds up, below the cap", function()
    assert.equals(300, ramp:speed(0))
    for t = 0, 300 do
      assert.is_true(ramp:speed(t + 1) > ramp:speed(t))
      assert.is_true(ramp:speed(t) < 800)
    end
    assert.is_near(800, ramp:speed(1000), 1e-6)
  end)

  it("covers 63% of the climb in one ramp time", function()
    assert.is_near(300 + 500 * 0.632, ramp:speed(40), 0.1)
  end)

  it("has a distance that matches summing the speed in tiny steps", function()
    local sum, dt = 0, 0.001
    for i = 0, 59999 do
      sum = sum + ramp:speed((i + 0.5) * dt) * dt
    end
    assert.is_near(sum, ramp:distance(60), 1e-3)
  end)

  it("inverts distance back to time", function()
    for _, t in ipairs({ 0, 0.01, 1, 17.3, 60, 900, 36000 }) do
      assert.is_near(t, ramp:time_at(ramp:distance(t)), 1e-6)
    end
    assert.has_error(function() ramp:time_at(-1) end)
  end)

  it("supports a constant speed", function()
    local flat = Ramp.new(400, 400, 10)
    assert.is_near(2.5, flat:time_at(1000), 1e-9)
  end)

  it("rejects impossible curves", function()
    assert.has_error(function() Ramp.new(0, 100, 10) end)
    assert.has_error(function() Ramp.new(200, 100, 10) end)
    assert.has_error(function() Ramp.new(100, 200, 0) end)
  end)
end)

describe("course", function()
  it("leaves at least a jump plus reaction time between obstacles", function()
    for seed = 1, 20 do
      local course, config, ramp = build(seed, 150000)
      local least = Config.airtime(config) + config.reaction_hard
      for i = 2, #course.obstacles do
        local a, b = course.obstacles[i - 1], course.obstacles[i]
        local rest = ramp:time_at(b.x - config.player_width) - ramp:time_at(a.x + a.kind.width)
        assert.is_true(rest >= least - 1e-6)
      end
    end
  end)

  it("gets denser in time but wider in pixels as speed rises", function()
    local course, _, ramp = build(4, 300000)
    local function averages(from, to)
      local seconds, pixels, n = 0, 0, 0
      for i = 2, #course.obstacles do
        local a, b = course.obstacles[i - 1].x, course.obstacles[i].x
        if a >= from and b < to then
          seconds = seconds + ramp:time_at(b) - ramp:time_at(a)
          pixels, n = pixels + b - a, n + 1
        end
      end
      return seconds / n, pixels / n
    end
    local early_seconds, early_pixels = averages(0, 12000)
    local late_seconds, late_pixels = averages(150000, 300000)
    assert.is_true(late_seconds < early_seconds)
    assert.is_true(late_pixels > early_pixels)
  end)

  it("starts clear and unlocks obstacle kinds over time", function()
    local seen = {}
    for seed = 1, 20 do
      local course, config, ramp = build(seed, 60000)
      assert.is_near(config.first_obstacle, ramp:time_at(course.obstacles[1].x - config.player_width), 1e-6)
      for _, obstacle in ipairs(course.obstacles) do
        assert.is_true(ramp:time_at(obstacle.x - config.player_width) >= obstacle.kind.from - 1e-6)
        seen[obstacle.kind.name] = true
      end
    end
    for _, kind in ipairs(Config.obstacles) do
      assert.is_true(seen[kind.name])
    end
  end)

  it("is the same however it is streamed in", function()
    local whole = build(9, 50000)
    local config = Config.build()
    local pieces = Course.new(config, new_ramp(config), Rng.new(9))
    for x = 0, 50000, 37 do
      pieces:extend(x)
    end
    pieces:extend(50000)
    assert.same(whole.obstacles, pieces.obstacles)
    assert.are_not.same(whole.obstacles, build(10, 50000).obstacles)
  end)

  it("prunes only what has been passed", function()
    local course = build(2, 20000)
    local second = course.obstacles[2]
    course:prune(second.x + second.kind.width)
    assert.equals(second, course.obstacles[1])
    course:prune(second.x + second.kind.width + 0.1)
    assert.are_not.equal(second, course.obstacles[1])
  end)
end)

describe("config", function()
  local function rejects(overrides, pattern)
    local ok, message = pcall(Config.build, overrides)
    assert.is_false(ok)
    assert.is_truthy(tostring(message):find(pattern, 1, true), message)
  end

  local function kind(overrides)
    local k = { name = "test", width = 30, height = 30, bottom = 0, weight = 1, from = 0 }
    for key, value in pairs(overrides) do
      k[key] = value
    end
    return { obstacles = { k } }
  end

  it("applies overrides without touching the defaults", function()
    assert.equals(120, Config.build({ jump_height = 120 }).jump_height)
    assert.equals(100, Config.build().jump_height)
  end)

  it("rejects unknown keys and non-positive, NaN or infinite values", function()
    rejects({ gravity = 5 }, "unknown config key 'gravity'")
    rejects({ step = 0 }, "step")
    rejects({ ramp_time = 0 / 0 }, "ramp_time")
    rejects({ max_speed = math.huge }, "max_speed")
    rejects({ jump_height = "high" }, "jump_height")
  end)

  it("rejects obstacles that can't be cleared fairly", function()
    rejects(kind({ height = 100 }), "cannot be jumped")
    rejects(kind({ width = 200 }), "cannot be jumped")
    rejects({ start_speed = 150 }, "cannot be jumped")
    rejects(kind({ bottom = 20 }), "too low to duck")
    rejects(kind({ bottom = 60 }), "passes over")
    rejects(kind({ from = 5 }), "from = 0")
    rejects(kind({ width = -1 }), "positive width")
    rejects({ obstacles = {} }, "from = 0")
    rejects({ obstacles = 3 }, "must be a list")
  end)

  it("rejects speeds too fast to see coming or to collide with", function()
    rejects({ max_speed = 1500 }, "too late to react")
    rejects({ step = 1 / 10 }, "tunnel")
    rejects({ max_speed = 200 }, "at least start_speed")
    rejects({ duck_height = 50 }, "duck_height")
    rejects({ reaction_hard = 2 }, "reaction_hard")
  end)
end)
