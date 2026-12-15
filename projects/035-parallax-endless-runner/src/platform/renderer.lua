--- Draws a game. Reads core state, never changes it, and keeps none of its
-- own beyond GPU resources: even the run cycle and dust are functions of the
-- distance and time they are drawn at.

local LAYERS = require("core.layers")
local Palette = require("platform.palette")
local Parallax = require("core.parallax")
local Ridge = require("core.ridge")
local Rng = require("core.rng")

local Renderer = {}
Renderer.__index = Renderer

local ACCENT = { 1, 0.82, 0.4 }
local SCARF = { 0.95, 0.3, 0.35 }
local WHITE = { 1, 1, 1 }
local STRIDE = 78 -- px of ground per full run cycle
local DUST_TIME = 0.3

local g = love.graphics

local function set(color, alpha)
  g.setColor(color[1], color[2], color[3], alpha or 1)
end

--- A filled silhouette as a triangle strip: ridge vertex, base vertex, ...
-- Uploaded once; each copy of the tile is then a single draw call.
local function build_tile(layer, rng)
  local vertices = {}
  for i, height in ipairs(Ridge.generate(rng, layer)) do
    local x = (i - 1) / layer.samples * layer.period
    vertices[#vertices + 1] = { x, -(layer.base + layer.rise * height) }
    vertices[#vertices + 1] = { x, 0 }
  end
  return g.newMesh(vertices, "strip", "static")
end

function Renderer.new(seed)
  local rng = Rng.new(seed)
  local self = setmetatable({
    seed = seed,
    tiles = {},
    small = g.newFont(12),
    medium = g.newFont(18),
    large = g.newFont(44),
    sky = g.newMesh(4, "fan", "dynamic"),
  }, Renderer)
  for _, layer in ipairs(LAYERS) do
    if layer.kind == "loop" then
      self.tiles[layer.name] = build_tile(layer, rng)
    end
  end
  return self
end

function Renderer:draw_sky(width, height, palette)
  local a, b = palette.top, palette.horizon
  self.sky:setVertices({
    { 0, 0, 0, 0, a[1], a[2], a[3], 1 },
    { width, 0, 0, 0, a[1], a[2], a[3], 1 },
    { width, height, 0, 0, b[1], b[2], b[3], 1 },
    { 0, height, 0, 0, b[1], b[2], b[3], 1 },
  })
  set(WHITE)
  g.draw(self.sky)
end

-- One routine per scatter style: (x, size, u, ground_y, color, palette).
local PROPS = {}

function PROPS.star(x, size, u, ground_y, _, palette)
  set(WHITE, palette.stars * (0.4 + 0.6 * u))
  g.rectangle("fill", x, u * u * ground_y * 0.75, size, size)
end

function PROPS.cloud(x, size, u, _, _, palette)
  set(Palette.mix(palette.horizon, WHITE, 0.35), 0.35)
  local y = 40 + u * 90
  g.rectangle("fill", x - 60 * size, y, 120 * size, 12 * size, 6 * size)
  g.rectangle("fill", x - 34 * size, y - 9 * size, 78 * size, 13 * size, 6 * size)
end

function PROPS.tree(x, size, u, ground_y, color)
  set(color)
  local height = (70 + 30 * u) * size
  g.rectangle("fill", x - 2.5 * size, ground_y - height * 0.4, 5 * size, height * 0.4)
  for tier = 0, 2 do
    local half = (22 - 5 * tier) * size
    local y = ground_y - height * (0.2 + 0.24 * tier)
    g.polygon("fill", x - half, y, x + half, y, x, y - height * 0.36)
  end
end

function PROPS.pebble(x, size, u, ground_y, _, palette)
  set(palette.horizon, 0.28)
  g.rectangle("fill", x - 5 * size, ground_y + 6 + u * 26, 10 * size, 2)
end

function PROPS.grass(x, size, u, ground_y, _, palette)
  set(Palette.mix(palette.near, { 0, 0, 0 }, 0.45))
  local base = ground_y + 74
  for blade = -2, 2 do
    local height = (20 + 8 * ((u * 7 + blade * 0.37) % 1)) * size
    local foot = x + blade * 5 * size
    g.polygon("fill", foot - 3, base, foot + 3, base, foot + blade * 3 * size, base - height)
  end
end

function Renderer:draw_layer(layer, scroll, view_width, ground_y, palette)
  local color = Palette.mix(palette.near, palette.horizon, layer.haze)
  if layer.kind == "loop" then
    set(color)
    local x, count = Parallax.tiles(layer, scroll, view_width)
    for i = 0, count - 1 do
      g.draw(self.tiles[layer.name], x + i * layer.period, ground_y)
    end
  else
    local draw_prop = PROPS[layer.style]
    Parallax.each_prop(layer, scroll, view_width, self.seed, function(x, size, u)
      draw_prop(x, size, u, ground_y, color, palette)
    end)
  end
end

local OBSTACLES = {}

function OBSTACLES.rock(w, h)
  g.polygon("fill", 0, 0, w * 0.15, -h * 0.7, w * 0.5, -h, w * 0.85, -h * 0.75, w, 0)
end

function OBSTACLES.logs(w, h)
  local r = h / 4
  for _, log in ipairs({ { r, r }, { w / 2, r }, { w - r, r }, { w * 0.28, 3 * r }, { w * 0.72, 3 * r } }) do
    g.circle("fill", log[1], -log[2], r)
  end
  g.rectangle("fill", r, -h / 2, w - 2 * r, h / 2)
end

function OBSTACLES.crates(w, h)
  g.setLineWidth(2)
  for i = 0, 1 do
    local y = -h / 2 * (i + 1)
    g.rectangle("line", 1, y + 1, w - 2, h / 2 - 2)
    g.line(1, y + 1, w - 1, y + h / 2 - 1)
    g.line(w - 1, y + 1, 1, y + h / 2 - 1)
  end
end

function OBSTACLES.drone(w, h, time)
  g.rectangle("fill", w * 0.15, -h * 0.7, w * 0.7, h * 0.7, 7)
  g.rectangle("fill", w / 2 - 1.5, -h, 3, h * 0.35)
  local blade = w / 2 * math.abs(math.cos(time * 25))
  g.rectangle("fill", w / 2 - blade, -h, blade * 2, 3)
end

local function draw_obstacles(game, camera_x, time, ground_y)
  set(ACCENT)
  for _, obstacle in ipairs(game.course.obstacles) do
    local kind = obstacle.kind
    g.push()
    g.translate(obstacle.x - camera_x, ground_y - kind.bottom)
    OBSTACLES[kind.name](kind.width, kind.height, time)
    g.pop()
  end
end

local function draw_runner(game, distance, y, ground_y)
  local c, runner = game.config, game.runner
  local x = c.player_x + c.player_width / 2
  local feet = ground_y - y
  if runner.landed_for < DUST_TIME then
    local t = runner.landed_for / DUST_TIME
    set(WHITE, 0.4 * (1 - t))
    g.circle("fill", x - 10 - 20 * t, ground_y - 3, 3 + 4 * t)
    g.circle("fill", x + 4 - 12 * t, ground_y - 3, 2 + 3 * t)
  end

  -- Driving the legs by distance, not time, is what stops feet from sliding.
  local phase = distance / STRIDE * 2 * math.pi
  local height = runner:height()
  local hip, neck = feet - height * 0.42, feet - height * 0.76
  local reach = runner.grounded and 12 or 9
  set(WHITE)
  g.setLineWidth(5)
  for leg = 0, 1 do
    local swing = runner.grounded and phase + leg * math.pi or 0.8 + leg * 2.2
    local lift = runner.grounded and math.max(0, math.sin(swing)) * 8 or 4 + leg * 4
    g.line(x - 1, hip, x + 3 + math.cos(swing) * reach / 2, (hip + feet) / 2, x + math.cos(swing) * reach, feet - lift)
  end
  g.setLineWidth(9)
  g.line(x - 2, hip, x + 3, neck)
  g.circle("fill", x + 5, neck - 4, 6)
  set(SCARF)
  g.setLineWidth(4)
  local wave = math.sin(phase * 0.7) * 3
  g.line(x + 2, neck + 2, x - 10, neck + wave, x - 21, neck + 2 - wave)
end

--- Shows what parallax hides: each layer's factor and wrapped offset, where
-- loop tiles meet, and the real hitboxes.
function Renderer:draw_inspector(game, camera_x, time, y, ground_y)
  local c = game.config
  g.setFont(self.small)
  g.setLineWidth(1)
  for i, layer in ipairs(LAYERS) do
    local scroll = Parallax.scroll(layer, camera_x, time)
    local period = layer.period or layer.cell
    set(WHITE, 0.9)
    g.print(layer.name, 12, 40 + i * 15)
    g.print(string.format("x%.2f", layer.factor), 84, 40 + i * 15)
    g.print(string.format("%.0f / %d px", scroll % period, period), 128, 40 + i * 15)
    if layer.kind == "loop" then
      local x, count = Parallax.tiles(layer, scroll, c.view_width)
      set(SCARF)
      for copy = 0, count do
        local seam = x + copy * period
        g.line(seam, ground_y - layer.base - layer.rise, seam, ground_y)
        g.print(layer.name, seam + 3, ground_y - layer.base - layer.rise)
      end
    end
  end
  set({ 0.3, 1, 0.5 })
  local height = game.runner:height()
  g.rectangle("line", c.player_x, ground_y - y - height, c.player_width, height)
  for _, obstacle in ipairs(game.course.obstacles) do
    local kind = obstacle.kind
    g.rectangle("line", obstacle.x - camera_x, ground_y - kind.bottom - kind.height, kind.width, kind.height)
  end
end

function Renderer:draw_hud(game, ui)
  local c = game.config
  g.setFont(self.medium)
  set(WHITE)
  g.print(game:meters() .. " m", 12, 10)
  g.printf("best " .. ui.best .. " m", 0, 10, c.view_width - 12, "right")
  set(WHITE, 0.25)
  g.rectangle("fill", 110, 18, 120, 6, 3)
  set(ACCENT)
  g.rectangle("fill", 110, 18, 120 * math.min(game.speed / c.max_speed, 1), 6, 3)
end

local MESSAGES = {
  title = { "DUSK RUNNER", "Space to run  -  hold to jump higher  -  Down to duck or dive" },
  paused = { "PAUSED", "Space or P to continue" },
  crashed = { "CRASHED", "Space to run again" },
}

function Renderer:draw_message(game, ui)
  local message = MESSAGES[ui.screen]
  if not message then
    return
  end
  local c = game.config
  local title, hint = message[1], message[2]
  if ui.screen == "crashed" and ui.is_record then
    title = "NEW BEST"
  end
  set({ 0, 0, 0 }, 0.35)
  g.rectangle("fill", 0, 112, c.view_width, 106)
  set(WHITE)
  g.setFont(self.large)
  g.printf(title, 0, 120, c.view_width, "center")
  g.setFont(self.medium)
  g.printf(hint, 0, 182, c.view_width, "center")
end

--- ui: { screen, best, is_record, inspect }
function Renderer:draw(game, ui)
  local c = game.config
  local window_w, window_h = g.getDimensions()
  local scale = math.min(window_w / c.view_width, window_h / c.view_height)
  local left, top = (window_w - c.view_width * scale) / 2, (window_h - c.view_height * scale) / 2
  local distance, y, time = game:view()
  local camera_x = distance - c.player_x
  local ground_y = c.view_height - c.ground_height
  local palette = Palette.at(distance)

  g.push("all")
  g.setScissor(left, top, c.view_width * scale, c.view_height * scale)
  g.translate(left, top)
  g.scale(scale)

  self:draw_sky(c.view_width, ground_y, palette)
  local function draw_layers(foreground)
    for _, layer in ipairs(LAYERS) do
      if (layer.foreground or false) == foreground then
        local scroll = Parallax.scroll(layer, camera_x, time)
        -- The ground slab goes in just before the layer that scrolls with it.
        if layer.name == "ground" then
          set(palette.near)
          g.rectangle("fill", 0, ground_y, c.view_width, c.ground_height)
        end
        self:draw_layer(layer, scroll, c.view_width, ground_y, palette)
      end
    end
  end
  draw_layers(false)
  draw_obstacles(game, camera_x, time, ground_y)
  draw_runner(game, distance, y, ground_y)
  draw_layers(true)

  if ui.inspect then
    self:draw_inspector(game, camera_x, time, y, ground_y)
  end
  self:draw_hud(game, ui)
  self:draw_message(game, ui)
  g.pop()
end

return Renderer
