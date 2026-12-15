--- Tuning values and the checks that keep the game fair.
--
-- Distances are in pixels, times in seconds, heights are measured up from
-- the ground. Config.build does more than type checks: it proves from the
-- jump arc that every obstacle can be cleared at the slowest speed (the hard
-- case, see below) and seen early enough at the fastest one. A bad tweak
-- fails at startup instead of creating an impossible run ten minutes in.

local Config = {}

Config.defaults = {
  view_width = 800,
  view_height = 400,
  ground_height = 72, -- from the bottom of the view to the ground line

  step = 1 / 120, -- fixed simulation step
  max_frame = 0.1, -- longer frames (window drag, breakpoint) are clamped

  start_speed = 290, -- px/s
  max_speed = 760,
  ramp_time = 45, -- 63% of the way to max_speed after this long
  crash_drag = 5, -- how quickly the world coasts to a stop after a crash

  player_x = 140, -- screen position of the runner's left edge
  player_width = 22,
  stand_height = 44,
  duck_height = 24,

  jump_height = 100, -- apex of a full (held) jump
  apex_time = 0.32, -- time to reach it; gravity is derived from these two
  release_gravity = 2.4, -- gravity multiplier while rising with jump released
  dive_gravity = 3, -- gravity multiplier while ducking in the air
  jump_buffer = 0.12, -- a press this long before landing still jumps

  first_obstacle = 2.0, -- obstacle-free start
  reaction_easy = 0.95, -- rest between landing and the next obstacle...
  reaction_hard = 0.28, -- ...shrinking to this at top speed
  gap_jitter = 0.7, -- up to this much random extra rest
  min_jump_slack = 0.12, -- every jump must tolerate this much mistiming
  min_notice = 0.35, -- warning before a jump must begin, at top speed
}

--- Obstacles. `bottom` is the clearance underneath: 0 stands on the ground
-- (jump it), anything higher hangs in the air (duck it). `from` is the run
-- time at which the kind starts to appear.
Config.obstacles = {
  { name = "rock", width = 26, height = 24, bottom = 0, weight = 4, from = 0 },
  { name = "logs", width = 64, height = 30, bottom = 0, weight = 3, from = 8 },
  { name = "crates", width = 30, height = 54, bottom = 0, weight = 3, from = 16 },
  { name = "drone", width = 40, height = 34, bottom = 31, weight = 3, from = 24 },
}

local function is_positive(value)
  return type(value) == "number" and value > 0 and value < math.huge -- false for NaN
end

--- Seconds a full jump spends at or above `height`.
function Config.time_above(config, height)
  if height >= config.jump_height then
    return 0
  end
  return 2 * config.apex_time * math.sqrt(1 - height / config.jump_height)
end

function Config.airtime(config)
  return 2 * config.apex_time
end

local function check_obstacle(config, kind)
  local label = "obstacle '" .. tostring(kind.name) .. "' "
  if not (is_positive(kind.width) and is_positive(kind.height) and is_positive(kind.weight)) then
    error(label .. "needs a positive width, height and weight", 0)
  end
  if type(kind.bottom) ~= "number" or not (kind.bottom >= 0)
    or type(kind.from) ~= "number" or not (kind.from >= 0) then
    error(label .. "needs bottom and from >= 0", 0)
  end
  if kind.bottom > 0 then
    if kind.bottom <= config.duck_height then
      error(label .. "is too low to duck under", 0)
    elseif kind.bottom >= config.stand_height then
      error(label .. "passes over a standing runner", 0)
    end
    return
  end
  -- Airtime is constant, so a jump covers the least ground at the lowest
  -- speed: if start_speed can clear it, every later speed can too.
  local crossing = (kind.width + config.player_width) / config.start_speed
  if Config.time_above(config, kind.height) - crossing < config.min_jump_slack then
    error(label .. "cannot be jumped fairly at start_speed", 0)
  end
end

local function check_fairness(config)
  if config.max_speed < config.start_speed then
    error("max_speed must be at least start_speed", 0)
  end
  if config.duck_height >= config.stand_height then
    error("duck_height must be below stand_height", 0)
  end
  if config.reaction_hard > config.reaction_easy then
    error("reaction_hard must not exceed reaction_easy", 0)
  end
  local sight = (config.view_width - config.player_x - config.player_width) / config.max_speed
  if sight < config.apex_time + config.min_notice then
    error("obstacles appear too late to react to at max_speed", 0)
  end
  local narrowest, has_opener = math.huge, false
  for _, kind in ipairs(config.obstacles) do
    check_obstacle(config, kind)
    narrowest = math.min(narrowest, kind.width)
    has_opener = has_opener or kind.from == 0
  end
  if not has_opener then
    error("at least one obstacle must have from = 0", 0)
  end
  -- Collision is tested once per step, so nothing may pass through the
  -- runner between two tests.
  if config.max_speed * config.step >= narrowest + config.player_width then
    error("step is too long: obstacles could tunnel through the runner", 0)
  end
end

--- Defaults merged with `overrides` (which may include an `obstacles` list).
function Config.build(overrides)
  local config = { obstacles = Config.obstacles }
  for key, value in pairs(Config.defaults) do
    config[key] = value
  end
  for key, value in pairs(overrides or {}) do
    if config[key] == nil then
      error("unknown config key '" .. tostring(key) .. "'", 0)
    end
    config[key] = value
  end
  for key in pairs(Config.defaults) do
    if not is_positive(config[key]) then
      error("config." .. key .. " must be a positive finite number", 0)
    end
  end
  if type(config.obstacles) ~= "table" then
    error("config.obstacles must be a list", 0)
  end
  check_fairness(config)
  return config
end

return Config
