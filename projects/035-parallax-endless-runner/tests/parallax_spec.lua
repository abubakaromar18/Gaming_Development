local LAYERS = require("core.layers")
local Parallax = require("core.parallax")
local Ridge = require("core.ridge")
local Rng = require("core.rng")
local hash = require("core.hash")

local VIEW = 800

local function props_at(layer, scroll)
  local props = {}
  Parallax.each_prop(layer, scroll, VIEW, 7, function(x, size, u, cell)
    props[cell] = { x = x, size = size, u = u }
  end)
  return props
end

describe("scrolling", function()
  it("moves layers in proportion to their factor", function()
    assert.equals(0, Parallax.scroll({ factor = 0 }, 5000, 9))
    assert.equals(500, Parallax.scroll({ factor = 0.1 }, 5000, 9))
    assert.equals(5000, Parallax.scroll({ factor = 1 }, 5000, 9))
  end)

  it("drifts with time even when the camera is still", function()
    assert.equals(70, Parallax.scroll({ factor = 0.1, drift = 7 }, 0, 10))
  end)
end)

describe("looping tiles", function()
  it("cover the whole view at every offset, without a spare copy", function()
    for _, period in ipairs({ 90, 333, 800, 1280 }) do
      local layer = { period = period }
      for scroll = -2000, 2000, 13.7 do
        local x, count = Parallax.tiles(layer, scroll, VIEW)
        assert.is_true(x <= 0 and x > -period)
        assert.is_true(x + count * period >= VIEW)
        assert.is_true(x + (count - 1) * period < VIEW)
      end
    end
  end)

  it("move smoothly across the wrap", function()
    local layer = { period = 500 }
    -- The content at screen x is tile coordinate (x - first) % period, which
    -- must advance by exactly the scroll delta, including over the seam.
    local function content_at_left(scroll)
      local x = Parallax.tiles(layer, scroll, VIEW)
      return -x
    end
    for scroll = 0, 1500, 3 do
      local moved = (content_at_left(scroll + 3) - content_at_left(scroll)) % 500
      assert.is_near(3, moved, 1e-9)
    end
  end)

  it("keep sub-pixel precision after a very long run", function()
    local layer = { period = 1280 }
    local far = 1280 * 1e6
    local x = Parallax.tiles(layer, far + 10.25, VIEW)
    assert.equals(-10.25, x)
  end)
end)

describe("ridge", function()
  local options = { samples = 64, cells = 4, octaves = 4 }

  it("ends where it starts, for every loop layer in the game", function()
    for _, layer in ipairs(LAYERS) do
      if layer.kind == "loop" then
        local heights = Ridge.generate(Rng.new(3), layer)
        assert.equals(layer.samples + 1, #heights)
        assert.equals(heights[1], heights[#heights])
      end
    end
  end)

  it("has no jump at the seam larger than those inside the tile", function()
    local smooth = { samples = 256, cells = 4, octaves = 2 }
    for seed = 1, 30 do
      local h = Ridge.generate(Rng.new(seed), smooth)
      local steepest = 0
      for i = 2, #h - 1 do
        steepest = math.max(steepest, math.abs(h[i] - h[i - 1]))
      end
      local across = math.abs(h[#h] - h[#h - 1])
      assert.is_true(across <= steepest * 1.5)
    end
  end)

  it("stays within [0, 1] and is reproducible", function()
    local a, b = Ridge.generate(Rng.new(5), options), Ridge.generate(Rng.new(5), options)
    assert.same(a, b)
    for _, height in ipairs(a) do
      assert.is_true(height >= 0 and height <= 1)
    end
    assert.are_not.same(a, Ridge.generate(Rng.new(6), options))
  end)

  it("rejects a fractional cell count, which would break the loop", function()
    assert.has_error(function() Ridge.generate(Rng.new(1), { samples = 8, cells = 2.5, octaves = 1 }) end)
  end)
end)

describe("hash", function()
  it("is uniform and uncorrelated between neighboring cells", function()
    local n, sum, product = 20000, 0, 0
    local buckets = {}
    for cell = 1, n do
      local a = hash(42, cell, 1)
      assert.is_true(a >= 0 and a < 1)
      local bucket = math.floor(a * 10)
      buckets[bucket] = (buckets[bucket] or 0) + 1
      sum = sum + a
      product = product + (a - 0.5) * (hash(42, cell + 1, 1) - 0.5)
    end
    assert.is_near(0.5, sum / n, 0.01)
    assert.is_near(0, product / n * 12, 0.04) -- correlation coefficient
    for bucket = 0, 9 do
      assert.is_near(n / 10, buckets[bucket], n / 10 * 0.12)
    end
  end)

  it("changes with the seed and the channel, and accepts negative cells", function()
    assert.are_not.equal(hash(1, 5, 1), hash(2, 5, 1))
    assert.are_not.equal(hash(1, 5, 1), hash(1, 5, 2))
    local h = hash(1, -5, 1)
    assert.is_true(h >= 0 and h < 1)
  end)
end)

describe("scattered props", function()
  local trees = { cell = 60, chance = 0.6, size = { 0.5, 2 }, reach = 30 }

  it("keep their look and slide by exactly the scroll", function()
    local before, after = props_at(trees, 1000), props_at(trees, 1025)
    local shared = 0
    for cell, prop in pairs(before) do
      if after[cell] then
        shared = shared + 1
        assert.equals(prop.size, after[cell].size)
        assert.equals(prop.u, after[cell].u)
        assert.is_near(25, prop.x - after[cell].x, 1e-9)
      end
    end
    assert.is_true(shared > 3)
  end)

  it("appear and vanish only while fully off-screen", function()
    local previous = props_at(trees, 0)
    for scroll = 5, 6000, 5 do
      local current = props_at(trees, scroll)
      for cell, prop in pairs(current) do
        if not previous[cell] then
          assert.is_true(prop.x - trees.reach * prop.size >= VIEW - 5)
        end
      end
      for cell, prop in pairs(previous) do
        if not current[cell] then
          assert.is_true(prop.x + trees.reach * prop.size <= 5)
        end
      end
      previous = current
    end
  end)

  it("are the same after leaving and coming back", function()
    local first = props_at(trees, 300)
    props_at(trees, 90000)
    assert.same(first, props_at(trees, 300))
  end)
end)

describe("layer table", function()
  it("is ordered back to front with a widening spread of factors", function()
    for i = 2, #LAYERS do
      assert.is_true(LAYERS[i].factor > LAYERS[i - 1].factor)
    end
    assert.is_true(LAYERS[#LAYERS].foreground)
  end)

  it("gives every loop layer a different repeat distance", function()
    local seen = {}
    for _, layer in ipairs(LAYERS) do
      if layer.kind == "loop" then
        local distance = layer.period / layer.factor
        assert.is_true(distance > VIEW * 3)
        assert.is_nil(seen[distance])
        seen[distance] = true
      end
    end
  end)
end)
