--- Small argument and config validators shared by the core modules.
--
-- Tuning values for game feel are easy to get subtly wrong (a negative
-- duration, a damping ratio of 30), and the symptom is "it feels weird"
-- rather than a crash. Every constructor validates its inputs so a bad
-- number fails loudly with the name of the field.

local Check = {}

local function is_number(v)
  return type(v) == "number" and v == v -- rejects NaN
end

function Check.number(name, v)
  if not is_number(v) then
    error(name .. " must be a number, got " .. tostring(v), 3)
  end
  return v
end

function Check.positive(name, v)
  if not is_number(v) or v <= 0 then
    error(name .. " must be a positive number, got " .. tostring(v), 3)
  end
  return v
end

function Check.non_negative(name, v)
  if not is_number(v) or v < 0 then
    error(name .. " must be zero or more, got " .. tostring(v), 3)
  end
  return v
end

--- Inclusive range check.
function Check.range(name, v, lo, hi)
  if not is_number(v) or v < lo or v > hi then
    error(string.format("%s must be in [%g, %g], got %s", name, lo, hi, tostring(v)), 3)
  end
  return v
end

function Check.table(name, v)
  if type(v) ~= "table" then
    error(name .. " must be a table, got " .. type(v), 3)
  end
  return v
end

function Check.clamp(v, lo, hi)
  if v < lo then
    return lo
  elseif v > hi then
    return hi
  end
  return v
end

return Check
