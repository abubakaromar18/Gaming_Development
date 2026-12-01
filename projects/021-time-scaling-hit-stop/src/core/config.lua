--- Tuning values and their validation. Arena.new merges overrides into these
-- defaults, so tests can change timings without touching code. Every
-- duration is in seconds of the clock that owns it (see arena.lua).

local Config = {}

Config.defaults = {
  width = 640,
  height = 400,
  player_hp = 5,
  player_speed = 230, -- px/s
  player_radius = 10,
  invulnerable_time = 1.0,

  attack_cooldown = 0.3,
  attack_active = 0.1, -- the swing hits during this window
  attack_range = 50,
  attack_arc = 1.2, -- half-angle in radians
  attack_buffer = 0.15, -- a press is remembered this long (game time)
  knockback = 280, -- px/s, decays with knockback_drag
  knockback_drag = 7,

  enemy_hp = 3,
  enemy_speed = 55,
  enemy_radius = 12,
  enemy_fire_interval = 1.6,
  enemy_bullet_speed = 150,
  spawn_interval = 1.6,
  max_enemies = 7,

  -- Hit-stop: short freezes that sell impact. Light hits freeze only the
  -- two fighters; kills and getting hurt freeze the whole fight.
  hitstop_victim = 0.07,
  hitstop_attacker = 0.05,
  hitstop_kill = 0.12,
  hitstop_hurt = 0.18,
  hitstop_cap = 0.25, -- no single freeze may exceed this

  -- Bullet time: the world slows a lot, the player only a little.
  bullet_time_world = 0.25,
  bullet_time_player = 0.6,
  bullet_time_ramp_in = 0.12,
  bullet_time_ramp_out = 0.25,
  focus_max = 2.0, -- seconds of bullet time when full
  focus_regen = 0.4, -- focus per second while not in bullet time
  focus_min = 0.3, -- needed to start bullet time

  death_slowmo = 0.2,
  shake_kill = 5, -- px
  shake_hurt = 10,
  shake_decay = 30, -- px/s
}

local INTEGERS = { "player_hp", "enemy_hp", "max_enemies" }

function Config.build(overrides)
  overrides = overrides or {}
  local config = {}
  for key, value in pairs(Config.defaults) do
    config[key] = value
  end
  for key, value in pairs(overrides) do
    if Config.defaults[key] == nil then
      error("unknown config key '" .. tostring(key) .. "'", 2)
    end
    config[key] = value
  end
  for key, value in pairs(config) do
    if type(value) ~= "number" or not (value > 0) or value == math.huge then -- rejects NaN too
      error("config." .. key .. " must be a positive finite number", 2)
    end
  end
  for _, key in ipairs(INTEGERS) do
    if config[key] % 1 ~= 0 then
      error("config." .. key .. " must be an integer", 2)
    end
  end
  for _, key in ipairs({ "bullet_time_world", "bullet_time_player", "death_slowmo" }) do
    if config[key] > 1 then
      error("config." .. key .. " must be <= 1", 2)
    end
  end
  if config.focus_min > config.focus_max then
    error("config.focus_min must not exceed focus_max", 2)
  end
  return config
end

return Config
