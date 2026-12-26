--- The toolkit facade: play a preset, read back the results.
--
-- Gameplay code calls feel:play("heavy_hit", enemy.body, dx, dy) and moves
-- on. Feel owns the global effects (camera shake and hit-stop) and routes
-- the per-body ones to the Body it is given.
--
-- Every effect can be switched off on its own. That serves two purposes:
--   * the demo can compare juiced and unjuiced versions side by side, which
--     is the best way to *see* what each effect contributes;
--   * players can reduce or disable screen shake, a standard accessibility
--     option for motion sensitivity.

local Body = require("core.body")
local Check = require("core.check")
local Presets = require("core.presets")
local Shake = require("core.shake")

local Feel = {}
Feel.__index = Feel

Feel.EFFECTS = { "shake", "squash", "flash", "knockback", "hitstop" }

local MAX_SHAKE_SCALE = 2

function Feel.new(config, rng, presets)
  Check.table("config", config)
  presets = presets or Presets.DEFAULT
  Presets.validate(presets)
  local enabled = {}
  for _, effect in ipairs(Feel.EFFECTS) do
    enabled[effect] = true
  end
  local feel = setmetatable({
    config = config,
    presets = presets,
    shake = Shake.new(config.shake, rng),
    enabled = enabled,
    shake_scale = 1,
    hitstop = 0,
  }, Feel)
  -- Build one body now so a bad squash/flash/knockback config fails here,
  -- not on the first hit.
  feel:new_body()
  return feel
end

function Feel:new_body()
  return Body.new(self.config)
end

local function check_effect(self, effect)
  if self.enabled[effect] == nil then
    error("unknown effect '" .. tostring(effect) .. "'", 3)
  end
end

function Feel:set_enabled(effect, on)
  check_effect(self, effect)
  self.enabled[effect] = on and true or false
  if not on and effect == "shake" then
    self.shake:reset()
  elseif not on and effect == "hitstop" then
    self.hitstop = 0
  end
end

function Feel:toggle(effect)
  check_effect(self, effect)
  self:set_enabled(effect, not self.enabled[effect])
  return self.enabled[effect]
end

--- Turn every effect on or off at once (the "juice" master switch).
function Feel:set_all(on)
  for _, effect in ipairs(Feel.EFFECTS) do
    self:set_enabled(effect, on)
  end
end

--- Scale the camera shake amplitude, clamped to [0, 2].
function Feel:set_shake_scale(scale)
  Check.number("shake scale", scale)
  self.shake_scale = Check.clamp(scale, 0, MAX_SHAKE_SCALE)
end

--- Fire a preset. `body` may be nil for purely global events.
-- (dx, dy) is the knockback direction; it is needed only if the preset
-- has knockback and a body is given.
function Feel:play(name, body, dx, dy)
  local preset = self.presets[name]
  if not preset then
    error("unknown preset '" .. tostring(name) .. "'", 2)
  end
  local on = self.enabled
  if preset.trauma and on.shake then
    self.shake:add(preset.trauma)
  end
  if preset.hitstop and on.hitstop then
    -- Overlapping hits don't stack freezes; the longest one wins.
    self.hitstop = math.max(self.hitstop, preset.hitstop)
  end
  if not body then
    return
  end
  if preset.squash and on.squash then
    body.squash:set(1 + preset.squash)
  end
  if preset.flash and on.flash then
    body.flash:trigger(preset.flash)
  end
  if preset.knockback and on.knockback then
    body.knockback:apply(dx, dy, preset.knockback.distance, preset.knockback.duration)
  end
end

--- Advance global effects by real time `dt`.
-- Returns how much of `dt` the simulation should run: 0 while frozen in
-- hit-stop, the remainder on the frame the freeze ends. The shake keeps
-- running during the freeze, which is what sells the impact.
function Feel:update(dt)
  Check.non_negative("dt", dt)
  self.shake:update(dt)
  if self.hitstop > 0 then
    local frozen = math.min(dt, self.hitstop)
    self.hitstop = self.hitstop - frozen
    return dt - frozen
  end
  return dt
end

function Feel:frozen()
  return self.hitstop > 0
end

--- Camera offset to apply this frame: dx, dy, angle.
function Feel:camera()
  if not self.enabled.shake then
    return 0, 0, 0
  end
  local x, y, angle = self.shake:offset()
  local s = self.shake_scale
  return x * s, y * s, angle * s
end

return Feel
