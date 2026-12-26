local Config = require("core.config")
local Input = require("platform.input")
local Rng = require("core.rng")

describe("rng", function()
  it("is reproducible and stays in range", function()
    local a, b = Rng.new(99), Rng.new(99)
    for _ = 1, 1000 do
      local v = a:next()
      assert.are.equal(v, b:next())
      assert.is_true(v >= 0 and v < 1)
    end
  end)

  it("rejects a NaN seed", function()
    assert.has_error(function()
      Rng.new(0 / 0)
    end)
  end)
end)

describe("config", function()
  it("hands out independent copies", function()
    local a, b = Config.default(), Config.default()
    a.shake.decay = 99
    assert.are_not.equal(99, b.shake.decay)
  end)

  it("validates the defaults and names the broken field", function()
    assert.has_no.errors(function()
      Config.validate(Config.default())
    end)
    local config = Config.default()
    config.arena.gravity = -1
    assert.has_error(function()
      Config.validate(config)
    end, "arena.gravity must be a positive number, got -1")
  end)
end)

describe("input", function()
  local function down(keys)
    return function(key)
      return keys[key] == true
    end
  end

  it("maps held and pressed keys to controls", function()
    local controls = Input.controls(down({ a = true }), { space = true, k = true })
    assert.is_true(controls.left)
    assert.is_false(controls.right)
    assert.is_true(controls.jump)
    assert.is_true(controls.heavy)
    assert.is_nil(controls.light)
  end)

  it("maps number keys to effect toggles and other keys to commands", function()
    assert.are.same({ "toggle", "flash" }, { Input.meta("3") })
    assert.are.same({ "command", "demo" }, { Input.meta("tab") })
    assert.is_nil(Input.meta("q"))
  end)

  it("parses seed, demo and frames", function()
    local o = Input.parse_args({ "12", "--frames", "600" }, 1)
    assert.are.equal(12, o.seed)
    assert.are.equal(600, o.frames)
    assert.is_true(o.demo)
    assert.are.equal(5, Input.parse_args({}, 5).seed)
    assert.has_error(function()
      Input.parse_args({ "--frames", "x" }, 1)
    end)
    assert.has_error(function()
      Input.parse_args({ "--fast" }, 1)
    end)
  end)
end)
