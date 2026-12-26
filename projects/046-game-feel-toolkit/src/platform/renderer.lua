--- Procedural drawing. Reads arena and feel state; never changes it.
--
-- The world is drawn in a fixed 960x540 logical space, letterboxed to the
-- window. Camera shake moves the world layer only: the HUD stays still, as
-- it should in a real game, or the UI becomes unreadable on big hits.

local Feel = require("core.feel")

local Renderer = {}
Renderer.__index = Renderer

local COLORS = {
  sky_top = { 0.10, 0.11, 0.19 },
  sky_bottom = { 0.20, 0.16, 0.28 },
  floor = { 0.15, 0.13, 0.20 },
  floor_edge = { 0.46, 0.40, 0.62 },
  wall = { 0.24, 0.21, 0.32 },
  player = { 0.30, 0.78, 0.86 },
  dummy = { 0.93, 0.55, 0.34 },
  eye = { 0.08, 0.07, 0.12 },
  shadow = { 0, 0, 0, 0.35 },
  swing_light = { 1, 1, 1, 0.75 },
  swing_heavy = { 1, 0.85, 0.35, 0.9 },
  blast = { 1, 0.75, 0.4 },
  text = { 0.92, 0.92, 0.96 },
  dim = { 0.55, 0.55, 0.65 },
  on = { 0.45, 0.90, 0.55 },
  off = { 0.90, 0.40, 0.40 },
  meter = { 0.95, 0.55, 0.35 },
}

local LABELS = {
  shake = "Screen shake",
  squash = "Squash & stretch",
  flash = "Hit flash",
  knockback = "Knockback",
  hitstop = "Hit-stop",
}

function Renderer.new()
  return setmetatable({
    font = love.graphics.newFont(14),
    title_font = love.graphics.newFont(20),
  }, Renderer)
end

local function mix(color, target, t)
  return color[1] + (target[1] - color[1]) * t,
    color[2] + (target[2] - color[2]) * t,
    color[3] + (target[3] - color[3]) * t
end

local function draw_background(a)
  -- Everything overdraws past the screen edges so the shaken camera never
  -- reveals a gap.
  love.graphics.setColor(COLORS.sky_top)
  love.graphics.rectangle("fill", -a.width, -a.height, a.width * 3, a.height)
  local bands = 12
  for i = 0, bands - 1 do
    local t = i / (bands - 1)
    love.graphics.setColor(mix(COLORS.sky_top, COLORS.sky_bottom, t))
    love.graphics.rectangle("fill", -a.width, i * a.floor / bands, a.width * 3, a.floor / bands + 1)
  end
  love.graphics.setColor(COLORS.floor)
  love.graphics.rectangle("fill", -a.width, a.floor, a.width * 3, a.height)
  love.graphics.setColor(COLORS.floor_edge)
  love.graphics.rectangle("fill", -a.width, a.floor, a.width * 3, 3)
  love.graphics.setColor(COLORS.wall)
  love.graphics.rectangle("fill", -a.width, -a.height, a.width + a.wall, a.floor + a.height)
  love.graphics.rectangle("fill", a.width - a.wall, -a.height, a.width + a.wall, a.floor + a.height)
end

--- Draw a body pivoted at its feet, so squash keeps it planted on the floor.
local function draw_body(x, y, size, body, color, facing, floor)
  local sx, sy = body.squash:scale()
  local w, h = size.w, size.h

  -- The shadow shrinks as the body rises, which helps read jump height.
  local lift = math.max(0, floor - y)
  local shadow = math.max(0.3, 1 - lift / 300)
  love.graphics.setColor(COLORS.shadow)
  love.graphics.ellipse("fill", x, floor + 2, w * 0.6 * sx * shadow, 6 * shadow)

  love.graphics.push()
  love.graphics.translate(x, y)
  love.graphics.scale(sx, sy)
  love.graphics.setColor(mix(color, { 1, 1, 1 }, body.flash:amount()))
  love.graphics.rectangle("fill", -w / 2, -h, w, h, 10, 10)
  love.graphics.setColor(COLORS.eye)
  local eye_x = facing * w * 0.18
  love.graphics.rectangle("fill", eye_x - 3, -h * 0.72, 6, 10, 2, 2)
  love.graphics.rectangle("fill", eye_x + facing * 12 - 3, -h * 0.72, 6, 10, 2, 2)
  love.graphics.pop()
end

local function draw_swing(arena)
  local p, a = arena.player, arena.config.arena
  if p.swing_left <= 0 then
    return
  end
  local t = 1 - p.swing_left / a.swing_time
  local heavy = p.swing_kind == "heavy_hit"
  local color = heavy and COLORS.swing_heavy or COLORS.swing_light
  love.graphics.setColor(color[1], color[2], color[3], color[4] * (1 - t))
  love.graphics.setLineWidth(heavy and 10 or 6)
  local cx, cy = p.x, p.y - a.player.h * 0.55
  local start = p.facing > 0 and -1.2 or math.pi + 1.2
  local sweep = (p.facing > 0 and 2.4 or -2.4) * (0.4 + 0.6 * t)
  love.graphics.arc("line", "open", cx, cy, a.attack_range * 0.8, start, start + sweep)
  love.graphics.setLineWidth(1)
end

local function draw_blast(arena)
  local a = arena.config.arena
  if arena.blast_left <= 0 then
    return
  end
  local t = 1 - arena.blast_left / a.blast_time
  love.graphics.setColor(COLORS.blast[1], COLORS.blast[2], COLORS.blast[3], 1 - t)
  love.graphics.setLineWidth(8 * (1 - t) + 1)
  love.graphics.circle("line", arena.blast_x, a.floor - 30, a.blast_radius * t)
  love.graphics.setLineWidth(1)
end

local function draw_world(arena)
  local a = arena.config.arena
  local dx, dy, angle = arena.feel:camera()
  love.graphics.push()
  love.graphics.translate(a.width / 2 + dx, a.height / 2 + dy)
  love.graphics.rotate(angle)
  love.graphics.translate(-a.width / 2, -a.height / 2)

  draw_background(a)
  draw_blast(arena)
  for _, d in ipairs(arena.dummies) do
    local facing = d.x < arena.player.x and 1 or -1
    draw_body(d.x, d.y, a.dummy, d.body, COLORS.dummy, facing, a.floor)
  end
  local p = arena.player
  draw_body(p.x, p.y, a.player, p.body, COLORS.player, p.facing, a.floor)
  draw_swing(arena)
  love.graphics.pop()
end

function Renderer:draw_hud(arena, ui)
  local feel = arena.feel
  love.graphics.setFont(self.title_font)
  love.graphics.setColor(COLORS.text)
  love.graphics.print("Game Feel Toolkit", 56, 18)
  love.graphics.setFont(self.font)

  local y = 52
  for i, effect in ipairs(Feel.EFFECTS) do
    local on = feel.enabled[effect]
    love.graphics.setColor(on and COLORS.on or COLORS.off)
    love.graphics.print(string.format("[%d] %-17s %s", i, LABELS[effect], on and "ON" or "OFF"), 56, y)
    y = y + 18
  end
  love.graphics.setColor(COLORS.dim)
  love.graphics.print(string.format("[0] all on/off    [-/=] shake %d%%", feel.shake_scale * 100 + 0.5), 56, y)

  -- Trauma meter: the raw trauma (outline) vs. the visible shake (fill).
  local mx, my, mw = 700, 22, 200
  love.graphics.setColor(COLORS.dim)
  love.graphics.print("trauma", mx, my)
  love.graphics.rectangle("line", mx, my + 18, mw, 10)
  love.graphics.setColor(COLORS.meter[1], COLORS.meter[2], COLORS.meter[3], 0.35)
  love.graphics.rectangle("fill", mx, my + 18, mw * feel.shake.trauma, 10)
  love.graphics.setColor(COLORS.meter)
  love.graphics.rectangle("fill", mx, my + 18, mw * feel.shake:intensity(), 10)
  love.graphics.setColor(COLORS.dim)
  love.graphics.print(string.format("hits %d%s", arena.hits, feel:frozen() and "   FROZEN" or ""), mx, my + 34)

  love.graphics.setColor(COLORS.dim)
  local hint = "A/D move   Space jump   J light   K heavy   L blast   Tab demo   R reset   Esc quit"
  if ui.demo then
    hint = "DEMO playing - Tab to take control   " .. hint
  end
  love.graphics.printf(hint, 0, arena.config.arena.height - 34, arena.config.arena.width, "center")
end

function Renderer:draw(arena, ui, window_w, window_h)
  local a = arena.config.arena
  local scale = math.min(window_w / a.width, window_h / a.height)
  love.graphics.clear(0, 0, 0)
  love.graphics.push()
  love.graphics.translate((window_w - a.width * scale) / 2, (window_h - a.height * scale) / 2)
  love.graphics.scale(scale)
  love.graphics.setScissor((window_w - a.width * scale) / 2, (window_h - a.height * scale) / 2,
    a.width * scale, a.height * scale)
  draw_world(arena)
  self:draw_hud(arena, ui)
  love.graphics.setScissor()
  love.graphics.pop()
end

return Renderer
