-- LÖVE entry point: wires love callbacks to the core. All game logic lives in
-- src/core; this file turns keys into controls, frame time into real dt, and
-- arena state into pixels. Note what is *not* here: no paused flag and no
-- "if paused then return". Pause is a reason on the game clock, so the ui
-- clock (and the blinking PAUSED text) keeps running on its own.

love.filesystem.setRequirePath("src/?.lua;src/?/init.lua;" .. love.filesystem.getRequirePath())

local Arena = require("core.arena")
local Input = require("platform.input")
local Renderer = require("platform.renderer")

-- A frame longer than this (window drag, breakpoint) counts as this long.
local MAX_FRAME = 0.1
local FIXED_DT = 1 / 60 -- used by --frames smoke runs

local options, arena, renderer
local show_inspector = true
local attack_pressed = false
local frames_left, frame_index

local function new_game()
  arena = Arena.new({ seed = options.seed })
  renderer = Renderer.new(arena.config.width, arena.config.height, options.seed)
end

-- Scripted input for smoke runs: circle the arena, swing often, and tap
-- bullet time, so every clock and effect gets exercised.
local function scripted_controls(i)
  local angle = i / 30
  return {
    move_x = math.cos(angle),
    move_y = math.sin(angle),
    attack = i % 12 == 0,
    focus = i % 240 > 120 and i % 240 < 180,
  }
end

function love.load(args)
  options = Input.parse_args(args, os.time())
  frames_left = options.frames
  frame_index = 0
  new_game()
end

function love.update(dt)
  if frames_left then
    frame_index = frame_index + 1
    arena:update(FIXED_DT, scripted_controls(frame_index))
    frames_left = frames_left - 1
    if frames_left <= 0 then
      print(string.format("ran %d frames: state=%s score=%d kills=%d hp=%d clocks=%d timers=%d",
        options.frames, arena.state, arena.score, arena.kills, arena.player.hp,
        #arena.ts:list(), arena.timers:count()))
      love.event.quit()
    end
    return
  end
  arena:update(math.min(dt, MAX_FRAME), Input.controls(love.keyboard.isDown, attack_pressed))
  attack_pressed = false
end

function love.keypressed(key, _, isrepeat)
  if isrepeat then
    return
  end
  if key == "escape" then
    love.event.quit()
  elseif key == "f3" then
    show_inspector = not show_inspector
  elseif key == "p" and arena.state == "playing" then
    arena:toggle_pause()
  elseif key == "r" and arena.state == "over" then
    options.seed = options.seed + 1
    new_game()
  elseif Input.is_attack_key(key) then
    attack_pressed = true
  end
end

-- Losing focus pauses for its own reason, so it can't cancel (or be
-- cancelled by) the pause menu.
function love.focus(focused)
  if arena.state == "playing" then
    arena:set_paused("focus", not focused)
  end
end

function love.draw()
  renderer:draw(arena, show_inspector)
end
