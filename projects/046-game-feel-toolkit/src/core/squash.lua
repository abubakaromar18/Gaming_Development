--- Squash and stretch with volume preservation.
--
-- The oldest animation principle: a body deforms under force but keeps its
-- volume. Stretch it to 1.3x tall and it becomes 1/1.3 as wide. Platformers
-- set the scale straight to an extreme on an event (stretch on jump, squash
-- on landing) and let it ease back; Celeste does exactly that on its
-- player sprite. Here a slightly underdamped spring does the easing, so the
-- body wobbles once past its rest shape, which reads as soft and alive.
--
-- Only the vertical scale is simulated; width is derived as 1 / height.

local Check = require("core.check")
local Spring = require("core.spring")

local Squash = {}
Squash.__index = Squash

function Squash.validate(config)
  Check.table("squash", config)
  Check.positive("squash.frequency", config.frequency)
  Check.range("squash.damping", config.damping, 0, 10)
  Check.positive("squash.min_scale", config.min_scale)
  Check.positive("squash.max_scale", config.max_scale)
  if config.min_scale >= 1 or config.max_scale <= 1 then
    error("squash.min_scale must be below 1 and squash.max_scale above 1", 2)
  end
end

function Squash.new(config)
  Squash.validate(config)
  return setmetatable({
    spring = Spring.new(config.frequency, config.damping, 1),
    min_scale = config.min_scale,
    max_scale = config.max_scale,
  }, Squash)
end

--- Snap the vertical scale to `scale_y` (above 1 stretches, below squashes).
function Squash:set(scale_y)
  Check.number("scale_y", scale_y)
  self.spring.value = Check.clamp(scale_y, self.min_scale, self.max_scale)
  self.spring.velocity = 0
end

function Squash:update(dt)
  self.spring:update(dt)
end

--- Current scale as sx, sy. sx * sy == 1, so the area never changes.
function Squash:scale()
  local sy = Check.clamp(self.spring.value, self.min_scale, self.max_scale)
  return 1 / sy, sy
end

return Squash
