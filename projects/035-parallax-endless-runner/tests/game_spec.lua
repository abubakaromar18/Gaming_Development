local Autopilot = require("core.autopilot")
local Config = require("core.config")
local Game = require("core.game")
local Runner = require("core.runner")

local STEP = Config.defaults.step
local IDLE = {}
local HOLD = { jump = true }

--- Presses jump, runs until landing, and returns apex and airtime.
local function jump(controls_at)
  local runner = Runner.new(Config.build())
  local apex, steps = 0, 0
  runner:step({ jump_pressed = true, jump = true }, STEP)
  repeat
    steps = steps + 1
    apex = math.max(apex, runner.y)
    runner:step(controls_at(steps * STEP), STEP)
  until runner.grounded
  return apex, (steps + 1) * STEP
end

local function play(game, seconds)
  for _ = 1, seconds / STEP do
    game:step(Autopilot.controls(game))
    if game.state == "crashed" then
      return
    end
  end
end

--- One obstacle kind only, so a test knows what is coming.
local function only(index)
  local source, kind = Config.obstacles[index], {}
  for key, value in pairs(source) do
    kind[key] = value
  end
  kind.from = 0
  return { obstacles = { kind } }
end

describe("runner", function()
  it("reaches the designed height and airtime on a held jump", function()
    local apex, airtime = jump(function() return HOLD end)
    assert.is_near(Config.defaults.jump_height, apex, 0.1)
    assert.is_near(2 * Config.defaults.apex_time, airtime, STEP * 1.01)
  end)

  it("hops lower when the key is tapped", function()
    local full = jump(function() return HOLD end)
    local tap = jump(function(t) return t < 0.05 and HOLD or IDLE end)
    assert.is_true(tap < full * 0.75 and tap > 20)
  end)

  it("dives back down when ducking in the air", function()
    local _, normal = jump(function() return HOLD end)
    local _, dive = jump(function(t) return t < 0.2 and HOLD or { duck = true } end)
    assert.is_true(dive < normal * 0.75)
  end)

  it("remembers a press made just before landing, but not an early one", function()
    local function press_before_landing(lead)
      local runner = Runner.new(Config.build())
      runner:step({ jump_pressed = true, jump = true }, STEP)
      local press_at = math.floor((2 * Config.defaults.apex_time - lead) / STEP)
      for i = 1, 100 do
        runner:step({ jump = true, jump_pressed = i == press_at }, STEP)
      end
      return not runner.grounded
    end
    assert.is_true(press_before_landing(0.08))
    assert.is_false(press_before_landing(0.3))
  end)

  it("does not bounce while the jump key is simply held", function()
    local runner = Runner.new(Config.build())
    runner:step({ jump_pressed = true, jump = true }, STEP)
    for _ = 1, 240 do
      runner:step(HOLD, STEP)
    end
    assert.is_true(runner.grounded)
  end)

  it("is shorter while ducking on the ground only", function()
    local runner = Runner.new(Config.build())
    runner:step({ duck = true }, STEP)
    assert.equals(Config.defaults.duck_height, runner:height())
    runner:step({ jump_pressed = true, jump = true, duck = true }, STEP)
    assert.equals(Config.defaults.stand_height, runner:height())
  end)
end)

describe("collisions", function()
  for index, kind in ipairs(Config.obstacles) do
    it("crash an idle runner into " .. kind.name, function()
      local game = Game.new(1, only(index))
      for _ = 1, 5 / STEP do
        game:step(IDLE)
      end
      assert.equals("crashed", game.state)
      local first = game.ramp:distance(Config.defaults.first_obstacle)
      assert.is_near(first, game.run_distance, Config.defaults.max_speed * STEP)
    end)

    it("can be avoided for " .. kind.name, function()
      local game = Game.new(1, only(index))
      play(game, 30)
      assert.equals("running", game.state)
    end)
  end

  it("let the runner duck under a drone but not stand", function()
    local game = Game.new(1, only(4))
    for _ = 1, 4 / STEP do
      game:step({ duck = true })
    end
    assert.equals("running", game.state)
  end)
end)

describe("game", function()
  it("is beatable: the bot survives four minutes on 40 seeds", function()
    for seed = 1, 40 do
      local game = Game.new(seed)
      play(game, 240)
      assert.equals("running", game.state, "seed " .. seed .. " ended at " .. game.time .. " s")
      assert.is_true(game.speed > 0.98 * game.config.max_speed)
    end
  end)

  it("keeps only nearby obstacles in memory", function()
    local game = Game.new(3)
    local most = 0
    for _ = 1, 120 / STEP do
      game:step(Autopilot.controls(game))
      most = math.max(most, #game.course.obstacles)
    end
    assert.is_true(most >= 1 and most <= 4)
  end)

  it("never pops an obstacle in on screen once the run has started", function()
    local game = Game.new(3)
    local known = {}
    for _, obstacle in ipairs(game.course.obstacles) do
      known[obstacle] = true
    end
    for _ = 1, 60 / STEP do
      local edge = game.distance - game.config.player_x + game.config.view_width
      for _, obstacle in ipairs(game.course.obstacles) do
        if not known[obstacle] then
          known[obstacle] = true
          assert.is_true(obstacle.x >= edge - game.config.max_speed * STEP)
        end
      end
      game:step(Autopilot.controls(game))
    end
  end)

  it("plays out identically at any frame rate", function()
    local function run(fps)
      local game = Game.new(11)
      -- Frame times that are exact in binary, so every rate ends on the
      -- same step.
      for _ = 1, 8 * fps do
        game:update(1 / fps, IDLE)
      end
      return game
    end
    local reference = run(64)
    assert.equals("crashed", reference.state)
    for _, fps in ipairs({ 16, 32, 128, 256 }) do
      local game = run(fps)
      assert.equals(reference.steps, game.steps)
      assert.equals(reference.run_distance, game.run_distance)
      assert.equals(reference.distance, game.distance)
    end
  end)

  it("doesn't lose a press on a frame too short to run a step", function()
    local game = Game.new(1)
    game:update(STEP / 4, { jump_pressed = true, jump = true })
    assert.equals(0, game.steps)
    game:update(STEP, HOLD)
    assert.is_false(game.runner.grounded)
  end)

  it("uses a press once when a slow frame runs several steps", function()
    local game = Game.new(1, { jump_height = 60, apex_time = 0.02, max_frame = 1, obstacles = {
      { name = "rock", width = 1, height = 1, bottom = 0, weight = 1, from = 0 },
    }, min_jump_slack = 0.001, start_speed = 700 })
    game:update(0.2, { jump_pressed = true, jump = true })
    assert.is_true(game.runner.grounded)
  end)

  it("clamps long frames and rejects invalid ones", function()
    local game = Game.new(1)
    game:update(30, IDLE)
    assert.is_true(game.time <= game.config.max_frame)
    assert.has_error(function() game:update(-1, IDLE) end)
    assert.has_error(function() game:update(0 / 0, IDLE) end)
  end)

  it("interpolates the view between steps", function()
    local game = Game.new(1)
    game:update(STEP * 2.5, IDLE)
    local distance = game:view()
    assert.is_near((game.previous.distance + game.distance) / 2, distance, 1e-6)
  end)

  it("coasts to a stop after a crash and freezes the score", function()
    local game = Game.new(1)
    while game.state == "running" do
      game:step(IDLE)
    end
    local meters, crash_distance, speed = game:meters(), game.distance, game.speed
    for _ = 1, 5 / STEP do
      game:step({ jump_pressed = true, jump = true })
    end
    assert.equals(meters, game:meters())
    assert.is_true(game.speed < 1e-6)
    assert.is_near(speed / game.config.crash_drag, game.distance - crash_distance, 1e-3)
    assert.is_true(game.runner.grounded)
  end)
end)
