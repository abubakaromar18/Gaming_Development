--- Keyboard mapping and command-line options.
--
-- Pure functions over key names, so they can be tested without LÖVE:
-- main.lua passes love.keyboard.isDown and the keys pressed this frame.

local Input = {}

Input.HELD = {
  left = { "a", "left" },
  right = { "d", "right" },
}

Input.PRESSED = {
  jump = { "space", "w", "up" },
  light = { "j", "z" },
  heavy = { "k", "x" },
  blast = { "l", "c" },
}

Input.TOGGLES = {
  ["1"] = "shake",
  ["2"] = "squash",
  ["3"] = "flash",
  ["4"] = "knockback",
  ["5"] = "hitstop",
}

Input.COMMANDS = {
  ["0"] = "juice_all",
  ["-"] = "shake_down",
  ["="] = "shake_up",
  tab = "demo",
  r = "reset",
  escape = "quit",
}

local function any_down(is_down, keys)
  for _, key in ipairs(keys) do
    if is_down(key) then
      return true
    end
  end
  return false
end

--- Build the arena controls from held keys and a set of pressed keys.
function Input.controls(is_down, pressed)
  local controls = {}
  for action, keys in pairs(Input.HELD) do
    controls[action] = any_down(is_down, keys)
  end
  for action, keys in pairs(Input.PRESSED) do
    for _, key in ipairs(keys) do
      if pressed[key] then
        controls[action] = true
      end
    end
  end
  return controls
end

--- Meta keys: returns ("toggle", effect), ("command", name) or nil.
function Input.meta(key)
  if Input.TOGGLES[key] then
    return "toggle", Input.TOGGLES[key]
  end
  if Input.COMMANDS[key] then
    return "command", Input.COMMANDS[key]
  end
  return nil
end

--- Options: [seed] [--demo] [--frames N]
function Input.parse_args(args, default_seed)
  local options = { seed = default_seed, demo = false }
  local i = 1
  while i <= #args do
    local arg = args[i]
    if arg == "--demo" then
      options.demo = true
    elseif arg == "--frames" then
      local n = tonumber(args[i + 1])
      if not n or n < 1 or n % 1 ~= 0 then
        error("--frames needs a positive whole number", 2)
      end
      options.frames = n
      options.demo = true
      i = i + 1
    elseif tonumber(arg) then
      options.seed = tonumber(arg)
    else
      error("unknown argument '" .. arg .. "'", 2)
    end
    i = i + 1
  end
  return options
end

return Input
