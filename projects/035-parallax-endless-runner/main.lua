-- LÖVE entry point: wires callbacks to the core. All rules live in src/core.
-- This file only owns the screens around a run: title (a bot plays behind
-- the menu), playing, paused and crashed.

love.filesystem.setRequirePath("src/?.lua;src/?/init.lua;" .. love.filesystem.getRequirePath())

local Autopilot = require("core.autopilot")
local Game = require("core.game")
local Input = require("platform.input")
local Renderer = require("platform.renderer")

local RESTART_DELAY = 0.4 -- so a late jump press doesn't skip the result
local FIXED_DT = 1 / 60 -- used by --frames smoke runs

local options, game, renderer
local screen = "title" -- "title", "playing", "paused" or "crashed"
local screen_time = 0
local best, is_record = 0, false
local jump_pressed, inspect = false, false
local frames_left

local function show(name)
  screen = name
  screen_time = 0
end

--- Each run gets the next seed: a new course, yet reproducible from the first.
local function new_run(name)
  game = Game.new(options.seed)
  options.seed = options.seed + 1
  show(name)
end

local function finish_smoke_run()
  print(string.format("ran %d frames: state=%s meters=%d speed=%.0f obstacles=%d",
    options.frames, game.state, game:meters(), game.speed, #game.course.obstacles))
  love.event.quit()
end

function love.load(args)
  options = Input.parse_args(args, os.time())
  renderer = Renderer.new(options.seed)
  frames_left = options.frames
  inspect = options.inspect
  new_run("title")
end

function love.update(dt)
  if frames_left then
    game:update(FIXED_DT, Autopilot.controls(game))
    frames_left = frames_left - 1
    if frames_left <= 0 then
      finish_smoke_run()
    end
    return
  end

  screen_time = screen_time + dt
  if screen == "title" then
    game:update(dt, Autopilot.controls(game))
  elseif screen ~= "paused" then
    game:update(dt, Input.controls(love.keyboard.isDown, jump_pressed))
  end
  jump_pressed = false

  if screen == "playing" and game.state == "crashed" then
    is_record = game:meters() > best
    best = math.max(best, game:meters())
    show("crashed")
  end
end

function love.keypressed(key, _, is_repeat)
  if is_repeat then
    return
  end
  if key == "escape" then
    love.event.quit()
  elseif key == "f3" then
    inspect = not inspect
  elseif key == "p" and (screen == "playing" or screen == "paused") then
    show(screen == "playing" and "paused" or "playing")
  elseif Input.is_jump_key(key) then
    if screen == "playing" then
      jump_pressed = true
    elseif screen == "paused" then
      show("playing")
    elseif screen == "title" or screen_time > RESTART_DELAY then
      new_run("playing")
    end
  end
end

function love.focus(focused)
  if not focused and screen == "playing" then
    show("paused")
  end
end

function love.draw()
  renderer:draw(game, { screen = screen, best = best, is_record = is_record, inspect = inspect })
end
