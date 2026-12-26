-- LÖVE entry point: wires callbacks to the core. All rules live in src/core.
--
-- The arena runs on a fixed 120 Hz step, so a run with the same seed and
-- inputs always plays out the same way. Key presses are collected between
-- steps and delivered to the first step that follows them.

love.filesystem.setRequirePath("src/?.lua;src/?/init.lua;" .. love.filesystem.getRequirePath())

local Arena = require("core.arena")
local Demo = require("core.demo")
local Input = require("platform.input")
local Renderer = require("platform.renderer")

local STEP = 1 / 120
local MAX_FRAME = 0.25 -- after a long hitch, drop time instead of spiraling
local SHAKE_STEP = 0.25

local options, arena, demo, renderer
local accumulator = 0
local pressed = {}
local frames_left

local function reset()
  -- Keep effect toggles across a reset, so A/B comparisons stay set up.
  local previous = arena and arena.feel
  arena = Arena.new({ seed = options.seed })
  demo = Demo.new()
  if previous then
    for effect, on in pairs(previous.enabled) do
      arena.feel:set_enabled(effect, on)
    end
    arena.feel:set_shake_scale(previous.shake_scale)
  end
end

local function step()
  local controls
  if options.demo then
    controls = demo:controls(arena)
  else
    controls = Input.controls(love.keyboard.isDown, pressed)
  end
  pressed = {}
  arena:update(STEP, controls)
end

local function run_command(name)
  local feel = arena.feel
  if name == "juice_all" then
    local any_on = false
    for _, on in pairs(feel.enabled) do
      any_on = any_on or on
    end
    feel:set_all(not any_on)
  elseif name == "shake_down" then
    feel:set_shake_scale(feel.shake_scale - SHAKE_STEP)
  elseif name == "shake_up" then
    feel:set_shake_scale(feel.shake_scale + SHAKE_STEP)
  elseif name == "demo" then
    options.demo = not options.demo
    demo = Demo.new()
  elseif name == "reset" then
    reset()
  elseif name == "quit" then
    love.event.quit()
  end
end

function love.load(args)
  options = Input.parse_args(args, os.time())
  renderer = Renderer.new()
  frames_left = options.frames
  reset()
end

function love.update(dt)
  if frames_left then
    step()
    frames_left = frames_left - 1
    if frames_left == 0 then
      print(string.format("ran %d steps: hits=%d sim_time=%.2fs real_time=%.2fs trauma=%.2f",
        options.frames, arena.hits, arena.sim_time, arena.time, arena.feel.shake.trauma))
      love.event.quit()
    end
    return
  end

  accumulator = math.min(accumulator + dt, MAX_FRAME)
  while accumulator >= STEP do
    step()
    accumulator = accumulator - STEP
  end
end

function love.keypressed(key)
  local kind, value = Input.meta(key)
  if kind == "toggle" then
    arena.feel:toggle(value)
  elseif kind == "command" then
    run_command(value)
  else
    pressed[key] = true
  end
end

function love.draw()
  local w, h = love.graphics.getDimensions()
  renderer:draw(arena, { demo = options.demo }, w, h)
end
