--- Keyboard -> the runner's controls, and command-line parsing. `is_down` is
-- injected (love.keyboard.isDown in the game, a table lookup in tests).
-- jump_pressed comes from love.keypressed because it is an edge.

local Input = {}

Input.BINDINGS = {
  jump = { "space", "up", "w" },
  duck = { "down", "s", "lshift" },
}

local function any_down(is_down, keys)
  for _, key in ipairs(keys) do
    if is_down(key) then
      return true
    end
  end
  return false
end

function Input.is_jump_key(key)
  return any_down(function(bound) return bound == key end, Input.BINDINGS.jump)
end

function Input.controls(is_down, jump_pressed)
  return {
    jump_pressed = jump_pressed,
    jump = any_down(is_down, Input.BINDINGS.jump),
    duck = any_down(is_down, Input.BINDINGS.duck),
  }
end

--- love . [seed] [--inspect] [--frames N]
-- --frames runs N fixed 1/60 s frames with the bot playing, then quits.
function Input.parse_args(args, default_seed)
  local options = { seed = default_seed, inspect = false }
  local i = 1
  while i <= #args do
    local arg = args[i]
    if arg == "--frames" then
      local n = tonumber(args[i + 1])
      if not n or n < 1 or n % 1 ~= 0 then
        error("--frames needs a positive integer", 0)
      end
      options.frames = n
      i = i + 1
    elseif arg == "--inspect" then
      options.inspect = true
    elseif tonumber(arg) then
      options.seed = tonumber(arg)
    else
      error("unknown argument '" .. tostring(arg) .. "'", 0)
    end
    i = i + 1
  end
  return options
end

return Input
