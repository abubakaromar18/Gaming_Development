--- The demo game: a small arena brawler built to show *which clock* each
-- piece of state lives on.
--
--   clock    what runs on it
--   ui       pause-menu blink                       (never stops)
--   game     screen shake, hit flashes, focus meter (stops on pause)
--   combat   parent of all fighting                 (global hit-stop on kills)
--   world    bullets, particles, enemy spawns       (bullet time 0.25x)
--   enemy#N  one enemy's movement and fire timer    (local hit-stop when struck)
--   player   movement, swing, cooldown, buffer      (bullet time 0.6x, attacker hit-stop)
--
-- Shake and flashes run on `game` so they keep animating *during* hit-stop;
-- that is what makes a freeze read as impact instead of a stutter.

local Config = require("core.config")
local Rng = require("core.rng")
local TimeScale = require("core.timescale")
local Timers = require("core.timers")

local Arena = {}
Arena.__index = Arena

local atan2 = math.atan2 or math.atan -- Lua 5.1/LuaJIT vs 5.4
local NO_INPUT = { move_x = 0, move_y = 0, attack = false, focus = false }
local PARTICLE_LIFE = 0.5

local function clamp(value, lo, hi)
  return math.max(lo, math.min(hi, value))
end

-- Smallest signed difference between two angles, in (-pi, pi].
local function angle_diff(a, b)
  local d = (a - b) % (2 * math.pi)
  if d > math.pi then
    d = d - 2 * math.pi
  end
  return d
end

function Arena.new(opts)
  opts = opts or {}
  local config = Config.build(opts.config)
  local ts = TimeScale.new()
  ts:add("ui")
  ts:add("game")
  ts:add("combat", "game")
  ts:add("world", "combat")
  ts:add("player", "combat")

  local self = setmetatable({
    config = config,
    ts = ts,
    timers = Timers.new(ts),
    rng = Rng.new(opts.seed or 1),
    state = "playing",
    score = 0,
    kills = 0,
    next_id = 1,
    enemies = {},
    bullets = {},
    particles = {},
    shake = 0,
    focus = config.focus_max,
    focus_was_held = false,
    bullet_time = nil, -- { world = handle, player = handle } while active
    blink = true,
    player = {
      x = config.width / 2,
      y = config.height / 2,
      hp = config.player_hp,
      facing = 0,
      cooldown = 0,
      swing = 0, -- seconds of active swing left
      swing_angle = 0,
      swing_hits = {},
      buffer = 0, -- buffered attack press, in player time
      invulnerable = 0,
    },
  }, Arena)

  self.timers:every("world", config.spawn_interval, function()
    self:spawn_enemy()
  end)
  self.timers:every("ui", 0.5, function()
    self.blink = not self.blink
  end)
  self:spawn_enemy()
  return self
end

----------------------------------------------------------------------------
-- Pause (reason-counted, on the game clock)
----------------------------------------------------------------------------

function Arena:set_paused(reason, on)
  if on then
    self.ts:pause("game", reason)
  else
    self.ts:resume("game", reason)
  end
end

function Arena:toggle_pause()
  self:set_paused("menu", not self.ts.clocks.game.pauses.menu)
end

function Arena:paused()
  return self.ts:paused("game")
end

----------------------------------------------------------------------------
-- Spawning and effects
----------------------------------------------------------------------------

function Arena:spawn_enemy()
  local c = self.config
  if self.state ~= "playing" or #self.enemies >= c.max_enemies then
    return
  end
  local id = self.next_id
  self.next_id = id + 1
  local x, y
  local side = self.rng:int(1, 4)
  if side == 1 then
    x, y = self.rng:range(0, c.width), c.enemy_radius
  elseif side == 2 then
    x, y = self.rng:range(0, c.width), c.height - c.enemy_radius
  elseif side == 3 then
    x, y = c.enemy_radius, self.rng:range(0, c.height)
  else
    x, y = c.width - c.enemy_radius, self.rng:range(0, c.height)
  end
  local enemy = {
    id = id,
    clock = self.ts:add("enemy#" .. id, "world"),
    x = x,
    y = y,
    vx = 0, -- knockback velocity
    vy = 0,
    hp = c.enemy_hp,
    flash = 0,
  }
  -- The fire timer runs on the enemy's own clock: a local hit-stop on this
  -- enemy delays its next shot, and removing the clock cancels the timer.
  local interval = c.enemy_fire_interval * self.rng:range(0.85, 1.15)
  self.timers:every(enemy.clock, interval, function()
    self:fire_at_player(enemy)
  end)
  self.enemies[#self.enemies + 1] = enemy
  return enemy
end

function Arena:fire_at_player(enemy)
  if self.state ~= "playing" then
    return
  end
  local p = self.player
  local angle = atan2(p.y - enemy.y, p.x - enemy.x) + self.rng:range(-0.12, 0.12)
  local speed = self.config.enemy_bullet_speed
  self.bullets[#self.bullets + 1] = {
    x = enemy.x,
    y = enemy.y,
    vx = math.cos(angle) * speed,
    vy = math.sin(angle) * speed,
  }
end

function Arena:burst(x, y, count)
  for _ = 1, count do
    local angle = self.rng:range(0, 2 * math.pi)
    local speed = self.rng:range(60, 220)
    self.particles[#self.particles + 1] = {
      x = x,
      y = y,
      vx = math.cos(angle) * speed,
      vy = math.sin(angle) * speed,
      life = PARTICLE_LIFE,
    }
  end
end

function Arena:hitstop(clock, duration)
  self.ts:hitstop(clock, math.min(duration, self.config.hitstop_cap))
end

function Arena:start_bullet_time()
  local c = self.config
  local ramps = { ramp_in = c.bullet_time_ramp_in, ramp_out = c.bullet_time_ramp_out }
  self.bullet_time = {
    world = self.ts:slowmo("world", c.bullet_time_world, ramps),
    player = self.ts:slowmo("player", c.bullet_time_player, ramps),
  }
end

function Arena:end_bullet_time()
  if self.bullet_time then
    self.bullet_time.world:release()
    self.bullet_time.player:release()
    self.bullet_time = nil
  end
end

----------------------------------------------------------------------------
-- Combat
----------------------------------------------------------------------------

function Arena:hit_enemy(enemy)
  local c, p = self.config, self.player
  enemy.hp = enemy.hp - 1
  enemy.flash = 1
  if enemy.hp > 0 then
    local dx, dy = enemy.x - p.x, enemy.y - p.y
    local dist = math.max(1e-6, math.sqrt(dx * dx + dy * dy))
    -- Knockback is set now but only moves the enemy once its local freeze
    -- ends: the hit lands, holds, then sends it flying.
    enemy.vx, enemy.vy = dx / dist * c.knockback, dy / dist * c.knockback
    self:hitstop(enemy.clock, c.hitstop_victim)
    self:hitstop("player", c.hitstop_attacker)
  else
    enemy.dead = true
    self.ts:remove(enemy.clock)
    self:burst(enemy.x, enemy.y, 16)
    self.score = self.score + 100
    self.kills = self.kills + 1
    self:hitstop("combat", c.hitstop_kill)
    self.shake = math.max(self.shake, c.shake_kill)
  end
end

function Arena:hurt_player()
  local c, p = self.config, self.player
  if p.invulnerable > 0 or self.state ~= "playing" then
    return
  end
  p.hp = p.hp - 1
  p.invulnerable = c.invulnerable_time
  self:hitstop("combat", c.hitstop_hurt)
  self.shake = math.max(self.shake, c.shake_hurt)
  if p.hp <= 0 then
    self.state = "over"
    self:end_bullet_time()
    self:burst(p.x, p.y, 30)
    -- Death slow-motion: the world winds down instead of cutting to a menu.
    self.ts:slowmo("world", c.death_slowmo, { ramp_in = 0.4 })
  end
end

-- Applies the active swing to every enemy inside its arc, once per swing.
function Arena:resolve_swing()
  local c, p = self.config, self.player
  for _, enemy in ipairs(self.enemies) do
    if not enemy.dead and not p.swing_hits[enemy.id] then
      local dx, dy = enemy.x - p.x, enemy.y - p.y
      local reach = c.attack_range + c.enemy_radius
      if dx * dx + dy * dy <= reach * reach
        and math.abs(angle_diff(atan2(dy, dx), p.swing_angle)) <= c.attack_arc then
        p.swing_hits[enemy.id] = true
        self:hit_enemy(enemy)
      end
    end
  end
end

----------------------------------------------------------------------------
-- Per-frame update
----------------------------------------------------------------------------

function Arena:update_focus(game_dt, held)
  local c = self.config
  if self.bullet_time then
    self.focus = math.max(0, self.focus - game_dt)
    if not held or self.focus <= 0 then
      self:end_bullet_time()
    end
  else
    self.focus = math.min(c.focus_max, self.focus + c.focus_regen * game_dt)
    -- Starts on the press, not while held, so an empty meter refilling
    -- doesn't re-trigger bullet time under a held key.
    if held and not self.focus_was_held and self.focus >= c.focus_min then
      self:start_bullet_time()
    end
  end
  self.focus_was_held = held
end

function Arena:update_player(dt, controls)
  local c, p = self.config, self.player
  -- The buffer counts down in player time, so a press during the player's
  -- own hit-stop is held until the freeze ends instead of being eaten.
  p.buffer = math.max(0, p.buffer - dt)
  if controls.attack then
    p.buffer = c.attack_buffer
  end

  local mx, my = controls.move_x, controls.move_y
  local len = math.sqrt(mx * mx + my * my)
  if len > 0 then
    mx, my = mx / len, my / len
    p.facing = atan2(my, mx)
    p.x = clamp(p.x + mx * c.player_speed * dt, c.player_radius, c.width - c.player_radius)
    p.y = clamp(p.y + my * c.player_speed * dt, c.player_radius, c.height - c.player_radius)
  end

  p.cooldown = math.max(0, p.cooldown - dt)
  p.invulnerable = math.max(0, p.invulnerable - dt)
  if p.swing > 0 then
    p.swing = math.max(0, p.swing - dt)
  end
  if p.buffer > 0 and p.cooldown == 0 then
    p.buffer = 0
    p.cooldown = c.attack_cooldown
    p.swing = c.attack_active
    p.swing_angle = p.facing
    p.swing_hits = {}
  end
  if p.swing > 0 then
    self:resolve_swing()
  end
end

function Arena:update_enemies()
  local c, p = self.config, self.player
  local alive = {}
  for _, enemy in ipairs(self.enemies) do
    if not enemy.dead then
      local dt = self.ts:dt(enemy.clock)
      local dx, dy = p.x - enemy.x, p.y - enemy.y
      local dist = math.sqrt(dx * dx + dy * dy)
      if dist > 1e-6 and self.state == "playing" then
        enemy.x = enemy.x + dx / dist * c.enemy_speed * dt
        enemy.y = enemy.y + dy / dist * c.enemy_speed * dt
      end
      enemy.x = clamp(enemy.x + enemy.vx * dt, c.enemy_radius, c.width - c.enemy_radius)
      enemy.y = clamp(enemy.y + enemy.vy * dt, c.enemy_radius, c.height - c.enemy_radius)
      local drag = math.exp(-c.knockback_drag * dt)
      enemy.vx, enemy.vy = enemy.vx * drag, enemy.vy * drag
      local touch = c.enemy_radius + c.player_radius
      if dist < touch and dt > 0 then -- a frozen enemy can't hurt anyone
        self:hurt_player()
      end
      alive[#alive + 1] = enemy
    end
  end
  self.enemies = alive
end

function Arena:update_bullets(dt)
  local c, p = self.config, self.player
  local kept = {}
  local touch = c.player_radius + 4
  for _, b in ipairs(self.bullets) do
    b.x = b.x + b.vx * dt
    b.y = b.y + b.vy * dt
    local dx, dy = b.x - p.x, b.y - p.y
    if self.state == "playing" and p.invulnerable == 0 and dx * dx + dy * dy < touch * touch then
      self:hurt_player()
    elseif b.x > -10 and b.x < c.width + 10 and b.y > -10 and b.y < c.height + 10 then
      kept[#kept + 1] = b
    end
  end
  self.bullets = kept
end

function Arena:update_particles(dt)
  local kept = {}
  for _, particle in ipairs(self.particles) do
    particle.life = particle.life - dt
    if particle.life > 0 then
      particle.x = particle.x + particle.vx * dt
      particle.y = particle.y + particle.vy * dt
      kept[#kept + 1] = particle
    end
  end
  self.particles = kept
end

--- Advances the game by one frame of real time. `controls` is
-- { move_x, move_y, attack (pressed this frame), focus (held) }.
function Arena:update(real_dt, controls)
  self.ts:update(real_dt)
  self.timers:update()
  if self:paused() then
    return -- input is ignored and nothing below the game clock moves
  end
  controls = controls or NO_INPUT

  local game_dt = self.ts:dt("game")
  self.shake = math.max(0, self.shake - self.config.shake_decay * game_dt)
  for _, enemy in ipairs(self.enemies) do
    enemy.flash = math.max(0, enemy.flash - 6 * game_dt)
  end

  if self.state == "playing" then
    self:update_focus(game_dt, controls.focus)
    self:update_player(self.ts:dt("player"), controls)
  end
  self:update_enemies()
  local world_dt = self.ts:dt("world")
  self:update_bullets(world_dt)
  self:update_particles(world_dt)
end

Arena.PARTICLE_LIFE = PARTICLE_LIFE

return Arena
