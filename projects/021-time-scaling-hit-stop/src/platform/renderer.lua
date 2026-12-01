--- Procedural drawing for the arena and the clock inspector. Reads arena
-- state, never changes it. Uses its own RNG for screen shake so drawing can't
-- perturb the simulation's random sequence.

local Rng = require("core.rng")
local Arena = require("core.arena")

local Renderer = {}
Renderer.__index = Renderer

local MARGIN = 12
local TOP = 34
local PANEL_W = 250
local FOOTER = 26

local COLORS = {
  background = { 0.06, 0.07, 0.1 },
  floor = { 0.1, 0.11, 0.15 },
  grid = { 0.14, 0.16, 0.21 },
  player = { 0.35, 0.9, 1 },
  swing = { 1, 1, 1, 0.55 },
  enemy = { 0.95, 0.35, 0.4 },
  bullet = { 1, 0.7, 0.25 },
  particle = { 1, 0.85, 0.5 },
  text = { 0.88, 0.9, 0.95 },
  dim = { 0.55, 0.58, 0.66 },
  bar_bg = { 0.17, 0.19, 0.25 },
  bar = { 0.4, 0.8, 1 },
  hitstop = { 1, 0.55, 0.3 },
  paused = { 0.75, 0.75, 0.8 },
  slow = { 0.55, 0.65, 1 },
  focus = { 0.6, 0.5, 1 },
  bullet_time = { 0.25, 0.35, 0.9 },
}

function Renderer.new(arena_w, arena_h, seed)
  return setmetatable({
    arena_w = arena_w,
    arena_h = arena_h,
    width = MARGIN * 3 + arena_w + PANEL_W,
    height = TOP + arena_h + FOOTER + MARGIN,
    rng = Rng.new(seed + 1),
    font = love.graphics.newFont(13),
    big = love.graphics.newFont(30),
  }, Renderer)
end

local function set(color, alpha)
  love.graphics.setColor(color[1], color[2], color[3], alpha or color[4] or 1)
end

local function hexagon(x, y, r)
  local points = {}
  for i = 0, 5 do
    local a = i * math.pi / 3 + math.pi / 6
    points[#points + 1] = x + math.cos(a) * r
    points[#points + 1] = y + math.sin(a) * r
  end
  return points
end

function Renderer:draw_arena(arena)
  local c, p, ts = arena.config, arena.player, arena.ts
  set(COLORS.floor)
  love.graphics.rectangle("fill", 0, 0, c.width, c.height)
  set(COLORS.grid)
  for x = 40, c.width - 1, 40 do
    love.graphics.line(x, 0, x, c.height)
  end
  for y = 40, c.height - 1, 40 do
    love.graphics.line(0, y, c.width, y)
  end

  for _, particle in ipairs(arena.particles) do
    set(COLORS.particle, particle.life / Arena.PARTICLE_LIFE)
    love.graphics.rectangle("fill", particle.x - 2, particle.y - 2, 4, 4)
  end

  for _, enemy in ipairs(arena.enemies) do
    local f = enemy.flash
    love.graphics.setColor(
      COLORS.enemy[1] + (1 - COLORS.enemy[1]) * f,
      COLORS.enemy[2] + (1 - COLORS.enemy[2]) * f,
      COLORS.enemy[3] + (1 - COLORS.enemy[3]) * f
    )
    love.graphics.polygon("fill", hexagon(enemy.x, enemy.y, c.enemy_radius))
    for i = 1, enemy.hp do
      love.graphics.rectangle("fill", enemy.x - 9 + (i - 1) * 7, enemy.y - c.enemy_radius - 7, 5, 3)
    end
    if ts:hitstop_remaining(enemy.clock) > 0 then
      set(COLORS.hitstop)
      love.graphics.circle("line", enemy.x, enemy.y, c.enemy_radius + 5)
    end
  end

  set(COLORS.bullet)
  for _, b in ipairs(arena.bullets) do
    love.graphics.circle("fill", b.x, b.y, 4)
  end

  if arena.state == "playing" then
    local game_time = ts:time("game")
    if p.invulnerable == 0 or math.floor(game_time * 16) % 2 == 0 then
      set(COLORS.player)
      love.graphics.circle("fill", p.x, p.y, c.player_radius)
      local tip = c.player_radius + 7
      love.graphics.polygon("fill",
        p.x + math.cos(p.facing) * tip, p.y + math.sin(p.facing) * tip,
        p.x + math.cos(p.facing + 2.5) * c.player_radius, p.y + math.sin(p.facing + 2.5) * c.player_radius,
        p.x + math.cos(p.facing - 2.5) * c.player_radius, p.y + math.sin(p.facing - 2.5) * c.player_radius)
    end
    if p.swing > 0 then
      set(COLORS.swing)
      love.graphics.arc("fill", p.x, p.y, c.attack_range + c.enemy_radius,
        p.swing_angle - c.attack_arc, p.swing_angle + c.attack_arc)
    end
  end

  -- Bullet-time tint follows the world clock's actual scale, so it fades
  -- with the ramps rather than snapping on and off.
  local slow = 1 - math.min(1, ts:scale("world") / math.max(ts:scale("combat"), 1e-6))
  if slow > 0 then
    set(COLORS.bullet_time, slow * 0.35)
    love.graphics.rectangle("fill", 0, 0, c.width, c.height)
  end
end

function Renderer:draw_hud(arena)
  local c, p = arena.config, arena.player
  love.graphics.setFont(self.font)
  set(COLORS.text)
  love.graphics.print("HP", MARGIN, 10)
  for i = 1, c.player_hp do
    set(i <= p.hp and COLORS.player or COLORS.bar_bg)
    love.graphics.rectangle("fill", MARGIN + 24 + (i - 1) * 16, 12, 12, 12)
  end
  set(COLORS.text)
  love.graphics.print(string.format("SCORE %06d", arena.score), MARGIN + 130, 10)
  love.graphics.print("FOCUS", MARGIN + 270, 10)
  set(COLORS.bar_bg)
  love.graphics.rectangle("fill", MARGIN + 320, 12, 160, 12)
  set(arena.bullet_time and COLORS.slow or COLORS.focus)
  love.graphics.rectangle("fill", MARGIN + 320, 12, 160 * arena.focus / c.focus_max, 12)
  set(COLORS.dim)
  love.graphics.print("move WASD  attack J/Space  bullet time Shift  pause P  inspector F3  restart R",
    MARGIN, TOP + self.arena_h + 6)
end

function Renderer:draw_inspector(arena)
  local ts = arena.ts
  local x = MARGIN * 2 + self.arena_w
  love.graphics.setFont(self.font)
  set(COLORS.text)
  love.graphics.print("CLOCKS", x, TOP)
  local y = TOP + 22
  for _, entry in ipairs(ts:list()) do
    local s = ts:status(entry.name)
    local indent = entry.depth * 10
    set(COLORS.text)
    love.graphics.print(entry.name, x + indent, y)
    local bar_x, bar_w = x + 120, 80
    set(COLORS.bar_bg)
    love.graphics.rectangle("fill", bar_x, y + 3, bar_w, 9)
    local color = COLORS.bar
    local tag = string.format("%.2fx", s.scale)
    if s.paused then
      color, tag = COLORS.paused, "pause"
    elseif s.hitstop > 0 then
      color, tag = COLORS.hitstop, "stop"
    elseif s.slowmos > 0 then
      color = COLORS.slow
    end
    set(color)
    love.graphics.rectangle("fill", bar_x, y + 3, bar_w * math.min(1, s.scale), 9)
    love.graphics.print(tag, bar_x + bar_w + 6, y)
    y = y + 17
    if y > TOP + self.arena_h - 40 then
      set(COLORS.dim)
      love.graphics.print("...", x, y)
      break
    end
  end
  set(COLORS.dim)
  love.graphics.print(string.format("timers: %d", arena.timers:count()), x, TOP + self.arena_h - 18)
end

function Renderer:draw(arena, show_inspector)
  local w, h = love.graphics.getDimensions()
  local scale = math.min(w / self.width, h / self.height)
  love.graphics.clear(COLORS.background)
  love.graphics.push()
  love.graphics.translate((w - self.width * scale) / 2, (h - self.height * scale) / 2)
  love.graphics.scale(scale)

  love.graphics.push()
  local shake = arena.shake
  love.graphics.translate(MARGIN + self.rng:range(-shake, shake), TOP + self.rng:range(-shake, shake))
  self:draw_arena(arena)
  love.graphics.pop()

  self:draw_hud(arena)
  if show_inspector then
    self:draw_inspector(arena)
  end

  love.graphics.setFont(self.big)
  local cx = MARGIN + self.arena_w / 2
  if arena:paused() then
    set(COLORS.background, 0.6)
    love.graphics.rectangle("fill", MARGIN, TOP, self.arena_w, self.arena_h)
    if arena.blink then -- toggled by a timer on the ui clock, which never pauses
      set(COLORS.text)
      love.graphics.printf("PAUSED", cx - 150, TOP + self.arena_h / 2 - 18, 300, "center")
    end
  elseif arena.state == "over" then
    set(COLORS.text)
    love.graphics.printf("GAME OVER", cx - 150, TOP + self.arena_h / 2 - 30, 300, "center")
    love.graphics.setFont(self.font)
    love.graphics.printf("R to play again", cx - 150, TOP + self.arena_h / 2 + 10, 300, "center")
  end
  love.graphics.pop()
end

return Renderer
