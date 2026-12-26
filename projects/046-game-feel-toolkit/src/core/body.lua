--- The per-entity half of the toolkit: everything a hit does to one body.
--
-- An entity that can be juiced owns a Body. The Body knows nothing about
-- the entity; it only accumulates feedback state that the game reads back
-- (displacement from knockback) and the renderer reads back (scale and
-- flash amount).

local Flash = require("core.flash")
local Knockback = require("core.knockback")
local Squash = require("core.squash")

local Body = {}
Body.__index = Body

function Body.new(config)
  return setmetatable({
    squash = Squash.new(config.squash),
    flash = Flash.new(config.flash),
    knockback = Knockback.new(config.knockback),
  }, Body)
end

--- Advance all effects; returns this step's knockback displacement.
function Body:update(dt)
  self.squash:update(dt)
  self.flash:update(dt)
  return self.knockback:update(dt)
end

return Body
