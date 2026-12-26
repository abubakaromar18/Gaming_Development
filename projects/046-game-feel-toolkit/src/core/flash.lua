--- Hit flash: a sprite turns solid white for a few frames, then fades.
--
-- The flash is the clearest "you hit it" signal a game has. It confirms the
-- hit even when the screen is busy, and it works with no art at all. The
-- shape is a hold at full white (two to eight frames in most action games)
-- followed by a short linear fade back to the normal colors.
--
-- amount() returns 0..1; the renderer blends the sprite color toward white
-- by that much.

local Check = require("core.check")

local Flash = {}
Flash.__index = Flash

function Flash.validate(config)
  Check.table("flash", config)
  Check.non_negative("flash.fade", config.fade)
end

function Flash.new(config)
  Flash.validate(config)
  return setmetatable({ fade = config.fade, hold_left = 0, fade_left = 0 }, Flash)
end

--- Start a flash that holds full white for `hold` seconds.
-- A hit during a flash extends it rather than cutting it short.
function Flash:trigger(hold)
  Check.non_negative("flash hold", hold)
  self.hold_left = math.max(self.hold_left, hold)
  self.fade_left = self.fade
end

function Flash:update(dt)
  local rest = dt
  if self.hold_left > 0 then
    local used = math.min(rest, self.hold_left)
    self.hold_left = self.hold_left - used
    rest = rest - used
  end
  if rest > 0 then
    self.fade_left = math.max(0, self.fade_left - rest)
  end
end

function Flash:amount()
  if self.hold_left > 0 then
    return 1
  end
  if self.fade == 0 then
    return 0
  end
  return self.fade_left / self.fade
end

return Flash
