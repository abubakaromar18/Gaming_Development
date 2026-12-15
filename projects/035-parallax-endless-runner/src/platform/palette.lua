--- Time-of-day colors, as a function of distance run. Pure math, no LÖVE.

local Palette = {}

local CYCLE = 24000 -- px of running for a full day

-- `near` is the color of scenery with no haze; `stars` is their opacity.
local KEYS = {
  { top = { 0.16, 0.13, 0.34 }, horizon = { 0.97, 0.55, 0.42 }, near = { 0.13, 0.09, 0.2 }, stars = 0.25 }, -- dusk
  { top = { 0.03, 0.04, 0.13 }, horizon = { 0.2, 0.25, 0.48 }, near = { 0.04, 0.05, 0.12 }, stars = 1 }, -- night
  { top = { 0.25, 0.3, 0.55 }, horizon = { 0.99, 0.75, 0.62 }, near = { 0.16, 0.13, 0.26 }, stars = 0.2 }, -- dawn
  { top = { 0.27, 0.55, 0.83 }, horizon = { 0.8, 0.91, 0.95 }, near = { 0.13, 0.27, 0.3 }, stars = 0 }, -- day
}

function Palette.mix(a, b, t)
  return { a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t }
end

--- Colors at `distance`; holds each key for a while, then blends to the next.
function Palette.at(distance)
  local position = (distance / CYCLE % 1) * #KEYS
  local index = math.floor(position)
  local from, to = KEYS[index % #KEYS + 1], KEYS[(index + 1) % #KEYS + 1]
  local t = math.max(0, (position - index) * 2 - 1)
  t = t * t * (3 - 2 * t)
  return {
    top = Palette.mix(from.top, to.top, t),
    horizon = Palette.mix(from.horizon, to.horizon, t),
    near = Palette.mix(from.near, to.near, t),
    stars = from.stars + (to.stars - from.stars) * t,
  }
end

return Palette
