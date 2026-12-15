local Input = require("platform.input")
local Palette = require("platform.palette")
local Rng = require("core.rng")

describe("rng", function()
  it("repeats its sequence for a seed and stays in range", function()
    local a, b = Rng.new(99), Rng.new(99)
    for _ = 1, 100 do
      local x = a:next()
      assert.equals(x, b:next())
      assert.is_true(x >= 0 and x < 1)
    end
    assert.has_error(function() Rng.new("x") end)
  end)
end)

describe("input", function()
  local function controls(...)
    local down = {}
    for _, key in ipairs({ ... }) do
      down[key] = true
    end
    return Input.controls(function(key) return down[key] == true end, false)
  end

  it("maps keys to held jump and duck", function()
    assert.same({ jump_pressed = false, jump = true, duck = false }, controls("space"))
    assert.same({ jump_pressed = false, jump = false, duck = true }, controls("s"))
    assert.is_true(Input.is_jump_key("up"))
    assert.is_false(Input.is_jump_key("down"))
  end)

  it("parses the seed and flags, and rejects the rest", function()
    assert.same({ seed = 5, inspect = false }, Input.parse_args({}, 5))
    assert.same({ seed = 12, inspect = true, frames = 60 },
      Input.parse_args({ "12", "--inspect", "--frames", "60" }, 5))
    assert.has_error(function() Input.parse_args({ "--frames", "0" }, 5) end)
    assert.has_error(function() Input.parse_args({ "--frames" }, 5) end)
    assert.has_error(function() Input.parse_args({ "--fast" }, 5) end)
  end)
end)

describe("palette", function()
  it("changes gradually, including where the day cycle wraps", function()
    local previous = Palette.at(0)
    for distance = 20, 50000, 20 do
      local current = Palette.at(distance)
      for _, name in ipairs({ "top", "horizon", "near" }) do
        for channel = 1, 3 do
          assert.is_near(previous[name][channel], current[name][channel], 0.02)
        end
      end
      assert.is_near(previous.stars, current.stars, 0.02)
      previous = current
    end
  end)
end)
