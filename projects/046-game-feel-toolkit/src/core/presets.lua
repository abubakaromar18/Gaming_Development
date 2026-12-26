--- Feel presets: one named event, many coordinated effects.
--
-- Juice works when effects fire together and scale together. A light jab
-- and a heavy smash should differ in every channel at once: more shake,
-- deeper squash, longer flash, further knockback, longer freeze. Keeping
-- them in one data table means a designer tunes "heavy_hit" in one place,
-- and gameplay code only says *what happened*, never *how it should feel*.
--
-- Every field is optional:
--   trauma     screen-shake trauma to add (0..1)
--   squash     signed scale change: 0.3 = 1.3x tall, -0.3 = 0.7x tall
--   flash      seconds of full white before the fade
--   knockback  { distance = px, duration = s }
--   hitstop    seconds to freeze the simulation

local Check = require("core.check")

local Presets = {}

Presets.DEFAULT = {
  jump = { squash = 0.32 },
  land = { squash = -0.28, trauma = 0.12 },
  swing = { squash = -0.1 },
  light_hit = {
    trauma = 0.3,
    squash = -0.18,
    flash = 0.06,
    knockback = { distance = 28, duration = 0.16 },
    hitstop = 0.05,
  },
  heavy_hit = {
    trauma = 0.6,
    squash = -0.32,
    flash = 0.12,
    knockback = { distance = 110, duration = 0.38 },
    hitstop = 0.12,
  },
  explosion = {
    trauma = 1.0,
    squash = 0.4,
    flash = 0.18,
    knockback = { distance = 220, duration = 0.55 },
    hitstop = 0.08,
  },
}

local FIELDS = { trauma = true, squash = true, flash = true, knockback = true, hitstop = true }

function Presets.validate_one(name, preset)
  Check.table("preset " .. name, preset)
  for field in pairs(preset) do
    if not FIELDS[field] then
      error("preset " .. name .. " has unknown field '" .. tostring(field) .. "'", 2)
    end
  end
  local prefix = "preset " .. name .. "."
  if preset.trauma ~= nil then
    Check.range(prefix .. "trauma", preset.trauma, 0, 1)
  end
  if preset.squash ~= nil then
    Check.range(prefix .. "squash", preset.squash, -0.9, 2)
  end
  if preset.flash ~= nil then
    Check.non_negative(prefix .. "flash", preset.flash)
  end
  if preset.hitstop ~= nil then
    Check.range(prefix .. "hitstop", preset.hitstop, 0, 0.5)
  end
  if preset.knockback ~= nil then
    Check.table(prefix .. "knockback", preset.knockback)
    Check.non_negative(prefix .. "knockback.distance", preset.knockback.distance)
    Check.positive(prefix .. "knockback.duration", preset.knockback.duration)
  end
end

function Presets.validate(presets)
  Check.table("presets", presets)
  for name, preset in pairs(presets) do
    Presets.validate_one(tostring(name), preset)
  end
end

return Presets
