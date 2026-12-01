local Arena = require("core.arena")

local FRAME = 1 / 60
local IDLE = { move_x = 0, move_y = 0, attack = false, focus = false }
local ATTACK = { move_x = 0, move_y = 0, attack = true, focus = false }
local FOCUS = { move_x = 0, move_y = 0, attack = false, focus = true }

-- An arena where nothing spawns or shoots on its own and the first enemy
-- stands just in front of the player (who faces +x).
local function quiet_arena(overrides)
  local config = { spawn_interval = 1000, enemy_fire_interval = 1000 }
  for k, v in pairs(overrides or {}) do
    config[k] = v
  end
  local arena = Arena.new({ seed = 1, config = config })
  local enemy = arena.enemies[1]
  enemy.x, enemy.y = arena.player.x + 30, arena.player.y
  return arena, enemy
end

local function far_enemy(arena)
  local enemy = arena:spawn_enemy()
  enemy.x, enemy.y = 30, 30
  return enemy
end

local function run(arena, frames, controls)
  for _ = 1, frames do
    arena:update(FRAME, controls or IDLE)
  end
end

describe("hit-stop in combat", function()
  it("freezes only the two fighters on a light hit", function()
    local arena, enemy = quiet_arena()
    local other = far_enemy(arena)
    arena:update(FRAME, ATTACK)
    assert.equals(2, enemy.hp)
    arena:update(FRAME, IDLE)
    assert.equals(0, arena.ts:dt(enemy.clock))
    assert.equals(0, arena.ts:dt("player"))
    assert.is_true(arena.ts:dt(other.clock) > 0)
    assert.is_true(arena.ts:dt("world") > 0)
  end)

  it("applies knockback only once the victim's freeze ends", function()
    local arena, enemy = quiet_arena()
    arena:update(FRAME, ATTACK)
    local x = enemy.x
    run(arena, 3) -- 0.05 s, inside the 0.07 s freeze
    assert.equals(x, enemy.x)
    run(arena, 3)
    assert.is_true(enemy.x > x + 1)
  end)

  it("freezes the whole fight on a kill while shake keeps animating", function()
    local arena, enemy = quiet_arena({ enemy_hp = 1 })
    local other = far_enemy(arena)
    local clock = enemy.clock
    arena:update(FRAME, ATTACK)
    assert.is_false(arena.ts:has(clock))
    assert.equals(1, #arena.enemies)
    assert.equals(100, arena.score)
    local shake = arena.shake
    arena:update(FRAME, IDLE)
    assert.equals(0, arena.ts:dt(other.clock))
    assert.equals(0, arena.ts:dt("player"))
    assert.is_true(arena.ts:dt("game") > 0)
    assert.is_true(arena.shake < shake)
  end)

  it("cancels a dead enemy's fire timer along with its clock", function()
    local arena = quiet_arena({ enemy_hp = 1 })
    assert.equals(1, arena.timers:count(arena.enemies[1].clock))
    local before = arena.timers:count()
    arena:update(FRAME, ATTACK)
    arena:update(FRAME, IDLE)
    assert.equals(before - 1, arena.timers:count())
  end)

  it("buffers an attack pressed during the player's freeze", function()
    local arena, enemy = quiet_arena({ attack_cooldown = 0.01, knockback = 1 })
    arena:update(FRAME, ATTACK)
    arena:update(FRAME, ATTACK) -- pressed while frozen
    assert.equals(0, arena.ts:dt("player"))
    assert.equals(2, enemy.hp)
    assert.is_true(arena.player.buffer > 0)
    run(arena, 6)
    assert.equals(1, enemy.hp)
  end)

  it("caps any single freeze", function()
    local arena = quiet_arena({ enemy_hp = 1, hitstop_kill = 2, hitstop_cap = 0.25 })
    arena:update(FRAME, ATTACK)
    assert.is_near(0.25, arena.ts:hitstop_remaining("combat"), 1e-12)
  end)

  it("lets frozen enemies hurt nobody", function()
    local arena, enemy = quiet_arena({ knockback = 1 })
    arena:update(FRAME, ATTACK)
    enemy.x, enemy.y = arena.player.x, arena.player.y -- overlapping, but frozen
    arena:update(FRAME, IDLE)
    assert.equals(arena.config.player_hp, arena.player.hp)
  end)
end)

describe("getting hurt", function()
  it("costs a life, grants invulnerability and freezes the fight", function()
    local arena, enemy = quiet_arena()
    enemy.x = 600
    local p = arena.player
    arena.bullets = { { x = p.x, y = p.y, vx = 0, vy = 0 }, { x = p.x, y = p.y, vx = 0, vy = 0 } }
    arena:update(FRAME, IDLE)
    assert.equals(arena.config.player_hp - 1, p.hp)
    assert.is_true(p.invulnerable > 0)
    assert.is_near(arena.config.hitstop_hurt, arena.ts:hitstop_remaining("combat"), 1e-12)
    assert.equals(arena.config.shake_hurt, arena.shake)
  end)

  it("ends the run with death slow-motion on the world", function()
    local arena, enemy = quiet_arena({ player_hp = 1 })
    enemy.x = 600
    local p = arena.player
    arena.bullets = { { x = p.x, y = p.y, vx = 0, vy = 0 } }
    arena:update(FRAME, IDLE)
    assert.equals("over", arena.state)
    run(arena, 60)
    assert.is_near(arena.config.death_slowmo, arena.ts:scale("world"), 1e-9)
  end)
end)

describe("bullet time", function()
  it("slows the world more than the player and drains focus in game time", function()
    local arena, enemy = quiet_arena({ enemy_speed = 1e-3 })
    enemy.x = 600
    run(arena, 30, FOCUS)
    assert.is_near(0.25, arena.ts:scale("world"), 1e-9)
    assert.is_near(0.6, arena.ts:scale("player"), 1e-9)
    -- starts on the first frame, drains on the 29 after it
    assert.is_near(arena.config.focus_max - 29 * FRAME, arena.focus, 1e-9)
    run(arena, 30, IDLE)
    assert.is_nil(arena.bullet_time)
    assert.is_near(1, arena.ts:scale("world"), 1e-9)
  end)

  it("ends when focus runs out and needs a fresh press to restart", function()
    local arena, enemy = quiet_arena({ enemy_speed = 1e-3, focus_max = 0.5, focus_min = 0.3, focus_regen = 1 })
    enemy.x = 600
    run(arena, 40, FOCUS) -- 0.67 s: drains the 0.5 s meter
    assert.is_nil(arena.bullet_time)
    run(arena, 60, FOCUS) -- refilled past focus_min, key still held
    assert.is_nil(arena.bullet_time)
    arena:update(FRAME, IDLE)
    arena:update(FRAME, FOCUS)
    assert.is_not_nil(arena.bullet_time)
  end)
end)

describe("pause", function()
  it("freezes play and input while the ui clock keeps blinking", function()
    local arena, enemy = quiet_arena()
    enemy.x = 600
    local p = arena.player
    local x, ex, blink = p.x, enemy.x, arena.blink
    arena:toggle_pause()
    run(arena, 31, { move_x = 1, move_y = 0, attack = true, focus = true })
    assert.equals(x, p.x)
    assert.equals(ex, enemy.x)
    assert.is_nil(arena.bullet_time)
    assert.are_not.equal(blink, arena.blink)
  end)

  it("needs every pause reason released", function()
    local arena = quiet_arena()
    arena:toggle_pause()
    arena:set_paused("focus", true)
    arena:toggle_pause()
    assert.is_true(arena:paused())
    arena:set_paused("focus", false)
    assert.is_false(arena:paused())
  end)
end)

describe("determinism", function()
  local function scripted(i)
    local angle = i / 30
    return {
      move_x = math.cos(angle),
      move_y = math.sin(angle),
      attack = i % 12 == 0,
      focus = i % 240 > 120 and i % 240 < 180,
    }
  end

  local function play(seed)
    local arena = Arena.new({ seed = seed })
    for i = 1, 1800 do
      arena:update(FRAME, scripted(i))
    end
    local positions = {}
    for _, e in ipairs(arena.enemies) do
      positions[#positions + 1] = string.format("%d:%.6f,%.6f", e.id, e.x, e.y)
    end
    return {
      score = arena.score,
      hp = arena.player.hp,
      state = arena.state,
      bullets = #arena.bullets,
      enemies = table.concat(positions, " "),
      world = arena.ts:time("world"),
    }
  end

  it("replays identically from the same seed and inputs", function()
    assert.same(play(42), play(42))
  end)

  it("plays a full scripted run with combat actually happening", function()
    local result = play(7)
    assert.is_true(result.score > 0)
    assert.is_true(result.world < 30) -- hit-stops and bullet time ate some world time
  end)
end)
