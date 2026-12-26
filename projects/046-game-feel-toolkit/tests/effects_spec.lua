local Config = require("core.config")
local Flash = require("core.flash")
local Knockback = require("core.knockback")
local Noise = require("core.noise")
local Rng = require("core.rng")
local Shake = require("core.shake")
local Spring = require("core.spring")
local Squash = require("core.squash")

local function run(fn, seconds, hz)
  local dt = 1 / hz
  for _ = 1, math.floor(seconds * hz + 0.5) do
    fn(dt)
  end
end

describe("noise", function()
  it("stays within [-1, 1] and is continuous", function()
    local noise = Noise.new(Rng.new(3))
    local previous = noise:sample(0)
    for i = 1, 5000 do
      local v = noise:sample(i * 0.01)
      assert.is_true(v >= -1 and v <= 1)
      assert.is_true(math.abs(v - previous) < 0.05, "jump at sample " .. i)
      previous = v
    end
  end)

  it("wraps with its period, including negative positions", function()
    local noise = Noise.new(Rng.new(9))
    assert.are.equal(noise:sample(1.25), noise:sample(1.25 + Noise.PERIOD))
    assert.are.equal(noise:sample(-3.5), noise:sample(-3.5 + Noise.PERIOD))
  end)
end)

describe("screen shake", function()
  local config
  before_each(function()
    config = Config.default().shake
  end)

  it("does nothing without trauma", function()
    local shake = Shake.new(config, Rng.new(1))
    shake:update(0.5)
    assert.are.same({ 0, 0, 0 }, { shake:offset() })
  end)

  it("clamps trauma to [0, 1]", function()
    local shake = Shake.new(config, Rng.new(1))
    shake:add(0.7)
    shake:add(0.7)
    assert.are.equal(1, shake.trauma)
    shake:add(-5)
    assert.are.equal(0, shake.trauma)
  end)

  it("decays linearly and is gone after 1 / decay seconds", function()
    local shake = Shake.new(config, Rng.new(1))
    shake:add(1)
    shake:update(0.5 / config.decay)
    assert.is_near(0.5, shake.trauma, 1e-9)
    shake:update(0.5 / config.decay + 1e-9)
    assert.are.equal(0, shake.trauma)
  end)

  it("scales visible shake by trauma squared, so small hits stay subtle", function()
    local shake = Shake.new(config, Rng.new(1))
    shake:add(0.3)
    assert.is_near(0.09, shake:intensity(), 1e-12)
  end)

  it("keeps offsets within the configured maximum times intensity", function()
    local shake = Shake.new(config, Rng.new(5))
    shake:add(1)
    for _ = 1, 200 do
      shake:update(1 / 240)
      local s = shake:intensity()
      local x, y, a = shake:offset()
      assert.is_true(math.abs(x) <= config.max_offset * s + 1e-9)
      assert.is_true(math.abs(y) <= config.max_offset * s + 1e-9)
      assert.is_true(math.abs(a) <= config.max_angle * s + 1e-9)
    end
  end)

  it("moves smoothly between frames instead of teleporting", function()
    local shake = Shake.new(config, Rng.new(5))
    shake:add(1)
    local px, py = shake:offset()
    local biggest = 0
    for _ = 1, 120 do
      shake:update(1 / 120)
      local x, y = shake:offset()
      biggest = math.max(biggest, math.abs(x - px), math.abs(y - py))
      px, py = x, y
    end
    -- Random-per-frame shake would routinely jump by up to 2 * max_offset.
    assert.is_true(biggest < config.max_offset * 0.5, "biggest frame jump " .. biggest)
  end)

  it("is reproducible from a seed and differs between seeds", function()
    local function sample(seed)
      local shake = Shake.new(config, Rng.new(seed))
      shake:add(1)
      shake:update(0.137)
      return { shake:offset() }
    end
    assert.are.same(sample(42), sample(42))
    assert.are_not.same(sample(42), sample(43))
  end)

  it("rejects bad tuning", function()
    config.decay = 0
    assert.has_error(function()
      Shake.new(config, Rng.new(1))
    end, "shake.decay must be a positive number, got 0")
  end)
end)

describe("spring", function()
  it("returns to its target", function()
    local spring = Spring.new(4, 0.4, 1)
    spring.value = 0.5
    run(function(dt)
      spring:update(dt)
    end, 3, 60)
    assert.is_true(spring:settled())
  end)

  it("overshoots when underdamped and not when critically damped", function()
    local function lowest_and_highest(damping)
      local spring = Spring.new(4, damping, 1)
      spring.value = 0.5
      local high = -math.huge
      run(function(dt)
        spring:update(dt)
        high = math.max(high, spring.value)
      end, 3, 120)
      return high
    end
    assert.is_true(lowest_and_highest(0.3) > 1.1)
    assert.is_true(lowest_and_highest(1.0) <= 1 + 1e-6)
  end)

  it("stays stable through a huge frame", function()
    local spring = Spring.new(10, 0.2, 1)
    spring.value = 1.8
    spring:update(5)
    assert.is_true(math.abs(spring.value - 1) < 0.01)
  end)

  it("gives nearly the same curve at 30 and 144 FPS", function()
    local function at(hz)
      local spring = Spring.new(4.5, 0.32, 1)
      spring.value = 0.6
      run(function(dt)
        spring:update(dt)
      end, 0.5, hz)
      return spring.value
    end
    assert.is_near(at(30), at(144), 0.01)
  end)
end)

describe("squash and stretch", function()
  local config
  before_each(function()
    config = Config.default().squash
  end)

  it("preserves area at every moment", function()
    local squash = Squash.new(config)
    squash:set(0.6)
    run(function(dt)
      squash:update(dt)
      local sx, sy = squash:scale()
      assert.is_near(1, sx * sy, 1e-12)
    end, 1, 60)
  end)

  it("clamps extreme values so a sprite never inverts", function()
    local squash = Squash.new(config)
    squash:set(-3)
    local _, sy = squash:scale()
    assert.are.equal(config.min_scale, sy)
    squash:set(10)
    _, sy = squash:scale()
    assert.are.equal(config.max_scale, sy)
  end)

  it("wobbles past rest once, then settles", function()
    local squash = Squash.new(config)
    squash:set(0.7)
    local crossed = false
    run(function(dt)
      squash:update(dt)
      local _, sy = squash:scale()
      crossed = crossed or sy > 1.02
    end, 2, 120)
    assert.is_true(crossed)
    local _, sy = squash:scale()
    assert.is_near(1, sy, 0.01)
  end)

  it("rejects limits that exclude the rest shape", function()
    config.min_scale = 1.2
    assert.has_error(function()
      Squash.new(config)
    end)
  end)
end)

describe("hit flash", function()
  it("holds full white, then fades linearly to zero", function()
    local flash = Flash.new({ fade = 0.1 })
    assert.are.equal(0, flash:amount())
    flash:trigger(0.05)
    flash:update(0.04)
    assert.are.equal(1, flash:amount())
    flash:update(0.06) -- 0.01 of hold, then 0.05 of fade
    assert.is_near(0.5, flash:amount(), 1e-9)
    flash:update(0.2)
    assert.are.equal(0, flash:amount())
  end)

  it("extends a flash on a second hit instead of cutting it short", function()
    local flash = Flash.new({ fade = 0.1 })
    flash:trigger(0.2)
    flash:update(0.05)
    flash:trigger(0.05)
    flash:update(0.1)
    assert.are.equal(1, flash:amount())
  end)

  it("ends instantly when there is no fade", function()
    local flash = Flash.new({ fade = 0 })
    flash:trigger(0.05)
    flash:update(0.06)
    assert.are.equal(0, flash:amount())
  end)
end)

describe("knockback", function()
  local function slide(hz, distance, duration)
    local kb = Knockback.new({ residual = 0.02 })
    kb:apply(3, 4, distance, duration)
    local x, y, steps = 0, 0, 0
    while kb:active() do
      local dx, dy = kb:update(1 / hz)
      x, y, steps = x + dx, y + dy, steps + 1
    end
    return x, y, steps
  end

  it("travels exactly the requested distance along the direction", function()
    local x, y = slide(60, 100, 0.3)
    assert.is_near(100, math.sqrt(x * x + y * y), 1e-9)
    assert.is_near(0.6, x / 100, 1e-9)
    assert.is_near(0.8, y / 100, 1e-9)
  end)

  it("lands in the same place at any frame rate", function()
    for _, hz in ipairs({ 24, 30, 60, 144, 240 }) do
      local x = slide(hz, 90, 0.35)
      assert.is_near(54, x, 1e-9)
    end
  end)

  it("lasts exactly its duration, which games use as hit-stun", function()
    local _, _, steps = slide(100, 50, 0.25)
    assert.are.equal(25, steps)
  end)

  it("front-loads the motion so the hit reads as a jolt", function()
    local kb = Knockback.new({ residual = 0.02 })
    kb:apply(1, 0, 100, 0.4)
    local first = kb:update(0.1)
    assert.is_true(first > 60, "first quarter moved " .. first)
  end)

  it("lets a new hit replace the current slide", function()
    local kb = Knockback.new({ residual = 0.02 })
    kb:apply(1, 0, 100, 0.4)
    kb:update(0.1)
    kb:apply(-1, 0, 10, 0.1)
    local total = 0
    while kb:active() do
      total = total + kb:update(1 / 60)
    end
    assert.is_near(-10, total, 1e-9)
  end)

  it("rejects a zero direction", function()
    local kb = Knockback.new({ residual = 0.02 })
    assert.has_error(function()
      kb:apply(0, 0, 10, 0.2)
    end, "knockback direction must not be zero")
  end)
end)
