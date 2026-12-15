--- Parallax scrolling math. Nothing here moves: given a camera position and
-- a time, these functions say where each layer's content belongs.
--
-- Keeping layers stateless (instead of doing layer.x = layer.x - speed * dt
-- every frame) means they can't drift apart, work in both directions, and can
-- be tested at any point of a run without simulating up to it.
--
-- A layer has a `factor`: 0 is glued to the screen (infinitely far), 1 moves
-- with the ground, above 1 is closer than the action. An optional `drift`
-- (px/s) moves it even when the camera is still, like clouds. Content comes in
-- two kinds:
--   loop     one tile of `period` px repeated forever
--   scatter  props placed by hashing their cell number, so they never repeat

local hash = require("core.hash")

local Parallax = {}

--- How far the layer has scrolled, in layer pixels, not yet wrapped.
function Parallax.scroll(layer, camera_x, time)
  return camera_x * layer.factor + (layer.drift or 0) * time
end

--- Copies of a looping tile needed to cover the view: the screen x of the
-- first one and how many follow, `period` apart. The offset is wrapped here,
-- in double precision, so the GPU's 32-bit floats only ever see small numbers.
-- Passing a raw offset is what makes scenery shimmer late in a long run.
function Parallax.tiles(layer, scroll, view_width)
  local offset = scroll % layer.period
  return -offset, math.ceil((view_width + offset) / layer.period)
end

--- Calls visit(x, size, u, cell) for each prop that may touch the view.
-- `size` is within layer.size, `u` in [0, 1) is spare variety for the
-- renderer. layer.reach is the farthest a prop of size 1 draws from its x,
-- so props enter and leave fully off-screen instead of popping.
function Parallax.each_prop(layer, scroll, view_width, seed, visit)
  local margin = layer.reach * layer.size[2]
  local first = math.floor((scroll - margin) / layer.cell)
  local last = math.floor((scroll + view_width + margin) / layer.cell)
  for cell = first, last do
    if hash(seed, cell, 1) < layer.chance then
      local x = (cell + hash(seed, cell, 2)) * layer.cell - scroll
      local size = layer.size[1] + (layer.size[2] - layer.size[1]) * hash(seed, cell, 3)
      visit(x, size, hash(seed, cell, 4), cell)
    end
  end
end

return Parallax
