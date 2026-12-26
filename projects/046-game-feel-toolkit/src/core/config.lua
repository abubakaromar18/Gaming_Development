--- Tuning values. Config.default() returns a fresh copy each call, so a
-- test or a menu can change one without affecting anyone else.

local Check = require("core.check")
local Flash = require("core.flash")
local Knockback = require("core.knockback")
local Shake = require("core.shake")
local Squash = require("core.squash")

local Config = {}

function Config.default()
  return {
    shake = {
      max_offset = 16, -- px at full trauma
      max_angle = 0.05, -- radians at full trauma
      frequency = 24, -- noise lattice points per second
      decay = 1.5, -- trauma lost per second
      exponent = 2,
    },
    squash = {
      frequency = 4.5,
      damping = 0.32, -- one visible wobble before settling
      min_scale = 0.45,
      max_scale = 1.8,
    },
    flash = { fade = 0.08 },
    knockback = { residual = 0.02 },
    arena = {
      width = 960,
      height = 540,
      floor = 440,
      wall = 40, -- inset of the walls from the screen edges
      gravity = 2800,
      jump_speed = 920,
      move_speed = 330,
      accel = 3200,
      attack_range = 100,
      attack_cooldown = 0.2,
      swing_time = 0.12,
      blast_radius = 280,
      blast_cooldown = 0.9,
      blast_time = 0.35,
      input_buffer = 0.15, -- a press waits this long at most (hit-stop, cooldowns)
      dummy_return_delay = 1.2, -- idle seconds before a dummy walks home
      dummy_return_speed = 90,
      player = { w = 44, h = 60 },
      dummy = { w = 50, h = 74 },
      dummy_count = 3,
    },
  }
end

function Config.validate(config)
  Check.table("config", config)
  Shake.validate(config.shake)
  Squash.validate(config.squash)
  Flash.validate(config.flash)
  Knockback.validate(config.knockback)
  local a = Check.table("arena", config.arena)
  for _, key in ipairs({
    "width", "height", "floor", "gravity", "jump_speed", "move_speed", "accel",
    "attack_range", "attack_cooldown", "swing_time", "blast_radius",
    "blast_cooldown", "blast_time",
  }) do
    Check.positive("arena." .. key, a[key])
  end
  Check.non_negative("arena.wall", a.wall)
  Check.non_negative("arena.input_buffer", a.input_buffer)
  Check.non_negative("arena.dummy_return_delay", a.dummy_return_delay)
  Check.non_negative("arena.dummy_return_speed", a.dummy_return_speed)
  Check.positive("arena.player.w", Check.table("arena.player", a.player).w)
  Check.positive("arena.player.h", a.player.h)
  Check.positive("arena.dummy.w", Check.table("arena.dummy", a.dummy).w)
  Check.positive("arena.dummy.h", a.dummy.h)
  Check.range("arena.dummy_count", a.dummy_count, 0, 8)
  if a.floor >= a.height then
    error("arena.floor must be above the bottom of the arena", 2)
  end
  local inner = a.width - 2 * a.wall
  local needed = a.player.w + a.dummy_count * a.dummy.w
  if inner <= needed then
    error("arena is too narrow for the player and dummies", 2)
  end
  return config
end

return Config
