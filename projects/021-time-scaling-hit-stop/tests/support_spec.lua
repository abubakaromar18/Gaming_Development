local Config = require("core.config")
local Rng = require("core.rng")
local Input = require("platform.input")

describe("config", function()
  it("fills defaults and applies overrides", function()
    local config = Config.build({ enemy_hp = 5 })
    assert.equals(5, config.enemy_hp)
    assert.equals(Config.defaults.player_hp, config.player_hp)
  end)

  it("rejects unknown keys and bad values", function()
    assert.has_error(function() Config.build({ speed = 1 }) end, "unknown config key 'speed'")
    assert.has_error(function() Config.build({ hitstop_kill = -0.1 }) end)
    assert.has_error(function() Config.build({ hitstop_kill = 0 / 0 }) end)
    assert.has_error(function() Config.build({ player_hp = 2.5 }) end)
    assert.has_error(function() Config.build({ bullet_time_world = 2 }) end)
    assert.has_error(function() Config.build({ focus_min = 3, focus_max = 2 }) end)
  end)
end)

describe("rng", function()
  it("repeats its sequence for a seed and stays in range", function()
    local a, b = Rng.new(99), Rng.new(99)
    for _ = 1, 100 do
      local x = a:next()
      assert.equals(x, b:next())
      assert.is_true(x >= 0 and x < 1)
      local n = a:int(1, 4)
      b:int(1, 4)
      assert.is_true(n >= 1 and n <= 4 and n % 1 == 0)
    end
  end)

  it("rejects non-numeric seeds", function()
    assert.has_error(function() Rng.new("x") end)
  end)
end)

describe("input", function()
  local function keys(list)
    local down = {}
    for _, key in ipairs(list) do
      down[key] = true
    end
    return function(key) return down[key] == true end
  end

  it("maps held keys to movement and focus, and the press edge to attack", function()
    local controls = Input.controls(keys({ "a", "up", "lshift" }), true)
    assert.same({ move_x = -1, move_y = -1, attack = true, focus = true }, controls)
    assert.is_false(Input.controls(keys({}), nil).attack)
  end)

  it("cancels opposite directions", function()
    local controls = Input.controls(keys({ "left", "d" }))
    assert.equals(0, controls.move_x)
  end)

  it("recognises attack keys", function()
    assert.is_true(Input.is_attack_key("j"))
    assert.is_false(Input.is_attack_key("p"))
  end)

  it("parses a seed and --frames", function()
    assert.same({ seed = 7, frames = 900 }, Input.parse_args({ "7", "--frames", "900" }, 1))
    assert.same({ seed = 1 }, Input.parse_args({}, 1))
    assert.has_error(function() Input.parse_args({ "--frames", "0" }, 1) end)
    assert.has_error(function() Input.parse_args({ "--bogus" }, 1) end)
  end)
end)
