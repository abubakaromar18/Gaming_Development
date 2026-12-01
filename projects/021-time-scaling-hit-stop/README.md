# 021 — Time Scaling & Hit-Stop

> A small arena brawler built on a tree of game clocks: hit-stop that freezes exactly the fighters involved, bullet time that slows the world more than the player, and a pause that stops the game but not the pause menu, with every timer bound to the clock it should live on.

**Stack:** Lua + LÖVE · **Level:** Starter · **Track:** Foundations

## What it is

Hit-Stop Arena: hexagon drones drift in from the edges and fire slow shots at you. You swing a short melee arc at them.

- **Light hit:** the victim and your blade freeze for a few frames, then the drone flies back. Other enemies keep moving.
- **Kill:** the whole fight freezes for 0.12 s while the screen shakes and the drone bursts.
- **Getting hit:** a longer freeze and a harder shake.
- **Shift:** bullet time. The world ramps down to 0.25x, but you only drop to 0.6x.
- **Death:** the world winds down to 0.2x instead of cutting straight to a menu.

The **clock inspector** on the right (F3) shows every clock's live scale, so you can watch the effects land.

```
 HP ■■■□□   SCORE 000300   FOCUS ███████░░░
 ┌───────────────────────────────┐  CLOCKS
 │                 ⬢ ◯           │  real        ██████ 1.00x
 │      •            (frozen)    │    ui        ██████ 1.00x
 │            ◗)))  ⬢            │    game      ██████ 1.00x
 │                               │      combat  ██████ 1.00x
 │    ⬢           •              │        world ██░░░░ 0.25x
 │                               │          enemy#3 ░░ stop
 └───────────────────────────────┘        player ████░░ 0.60x
```

## Gaming technique: time scaling and hit-stop

Games almost never run on one clock. Fighting games, character-action games and Smash-style brawlers sell impact with **hit-stop** (also called hit-lag or freeze frames): a handful of frames where the attacker and the victim stop dead. Your eye reads the pause as weight. **Slow motion** (Max Payne's bullet time, a Superhot-style world, a killcam) scales time instead of stopping it. **Pause** stops gameplay while menus keep animating. All three are the same idea: *some* of the game advances by a scaled `dt`, and the hard part is choosing which part.

This project models that as a **tree of clocks**. Each clock turns its parent's `dt` into its own:

```
real ─┬─ ui                        pause-menu blink           (never stops)
      └─ game        ◄ pause        shake, flashes, focus meter
           └─ combat ◄ global hit-stop (kills, getting hurt)
                ├─ world   ◄ bullet time 0.25x   bullets, particles, spawns
                │    └─ enemy#N ◄ local hit-stop   movement, fire timer
                └─ player  ◄ bullet time 0.6x + attacker hit-stop
```

Scaling compounds down the tree, so an effect lands exactly where it's applied:

- **Hit-stop counts down in parent time.** A 0.1 s freeze on `combat` is measured on `game`. Counted on the clock it freezes, it would never run out. A frame that ends partway through a freeze is split exactly: the frozen part runs at the hit-stop scale (0, or a small "near-freeze" value) and the rest runs normally. So a 0.1 s hit-stop costs exactly 0.1 s at 30, 60 or 144 FPS, and the tests check all three.
- **Overlapping hit-stops take the longer one instead of adding up.** A three-hit flurry doesn't stack into a half-second stall. The arena also caps any single freeze.
- **Local vs. global hit-stop.** A light hit freezes only `enemy#N` and `player`, so the fight around them keeps going. A kill freezes `combat`, which stops every fighter. Screen shake and hit flashes run on `game`, one level above, so they keep animating *during* the freeze. That's the difference between a freeze that reads as impact and one that reads as a stutter.
- **Slow motion with exact ramps.** Bullet time eases in and out with smoothstep. Each frame uses the curve's analytic integral (`x³ − x⁴/2`), so the world time consumed by a ramp doesn't depend on frame rate, even if the whole effect fits inside one long frame. Releasing the key halfway through the ramp-in eases back out from the current level without a jump.
- **Reason-counted pause.** `pause("game", "menu")` and `pause("game", "focus")` are separate holds. If the window loses focus while the pause menu is open, getting focus back doesn't unpause the game. Pausing a clock also freezes the countdowns of hit-stops and ramps below it, so they pick up where they left off.
- **Pause-aware timers.** `timers:after(clock, delay, fn)` and `timers:every(clock, interval, fn)` advance by their clock's `dt`. The enemy spawner runs on `world` (slows in bullet time), each drone's fire timer runs on its own clock (a local hit-stop delays its next shot), and the PAUSED blink runs on `ui`. Leftover time carries over, so `every(0.1)` fires exactly ⌊t / 0.1⌋ times at any frame rate. Removing a clock (a drone dies) cancels its timers.
- **Input buffering across the freeze.** An attack press is buffered in *player* time. A press during your own hit-stop isn't eaten, and it fires as soon as the freeze and cooldown allow. That's how action games keep hit-stop from feeling like input lag.

## Software engineering concepts

- **Hierarchy over flags.** There is no `paused` boolean or `if bullet_time then dt = dt * 0.25` scattered through the update. Each system reads `ts:dt(its_clock)`, and the tree decides. `main.lua` has no pause branch at all. Adding a new slowed or frozen region means adding a clock, not auditing every update function.
- **Explicit time ownership at the call site.** "Which time does this wait in?" is answered every time you create a timer or read a `dt`. The module comment in `arena.lua` lists every clock and what runs on it, and the tests check the boundaries: the kill freezes fighters but not shake, pause freezes play but not the ui blink.
- **Policies chosen to avoid surprises.** Hit-stops combine by *max* (never sum). Simultaneous slow-motions combine by *min*: two 0.5x effects stay 0.5x instead of becoming a surprising 0.25x. Speed-ups go through `set_base` (for example, a 0.75x accessibility speed setting) so they can't fight slow-motion effects.
- **Handles instead of IDs.** `slowmo()` returns an effect handle with `release()`, `cancel()` and `active()`, and timers return a handle with `cancel()` and `remaining()`. Callers own their effect's lifetime without a global registry.
- **Injected time and randomness, portable core.** Real `dt` is a parameter. One seeded MINSTD RNG drives spawns, aim jitter and particles. The renderer's shake uses its own generator so drawing can't perturb the simulation, and the same seed and inputs replay identically. The core runs unchanged on LuaJIT (LÖVE), Lua 5.1 and Lua 5.4.
- **Validated inputs.** `Config.build` rejects unknown keys, non-positive or NaN values, and impossible combinations (`focus_min > focus_max`). The time system rejects negative, NaN or infinite `dt`, durations and scales, duplicate clock names, and removing the root.

**Trade-offs**
- **Per-frame combination.** Hit-stop is split exactly within a frame, and each slow-motion's own ramp is integrated exactly. When two *different* ramps overlap inside a single frame, the frame uses the minimum of their averages rather than integrating the minimum of the curves. The error is bounded by one frame of ramp and invisible in play. Exact handling would mean sub-stepping at every effect breakpoint.
- **Variable dt into a scaled tree.** Scaling `dt` is simple and smooth, but collision checks still happen once per frame. A fixed-timestep game (see project 001) would instead feed the scaled time into its accumulator. Slow motion then means *fewer* fixed steps per frame, which needs render interpolation to stay smooth.
- **A tree, not a graph.** A clock has one parent. "The player is slowed by bullet time but not by the world's freeze" is expressed by making `player` a sibling of `world`. Effects that need to hit two branches are applied to their common ancestor (`combat`) or to both.
- **Clock per enemy.** It makes local hit-stop and per-enemy timers trivial. With thousands of entities you'd store a "frozen until" value per entity and keep the clock tree for regions.

## Architecture

```mermaid
flowchart LR
  subgraph platform [platform + main.lua - LÖVE]
    Keys[love.keyboard / keypressed] --> Input[input.lua controls]
    Focus[love.focus] -->|pause reason 'focus'| Arena
    Loop[love.update dt clamp] --> Arena
    Renderer[renderer.lua + clock inspector]
  end
  subgraph core [src/core - pure Lua]
    Arena[Arena:update] -->|1 real dt| TS[TimeScale clock tree]
    Arena -->|2| Timers[Timers bound to clocks]
    TS -->|per-clock dt| Timers
    TS -->|dt game / player / enemy#N / world| Sim[focus, player, enemies, bullets, particles]
    Sim -->|hitstop, slowmo, remove clock| TS
    Timers -->|spawn, fire, blink| Sim
  end
  Input --> Arena
  Sim --> Renderer
  TS -->|status per clock| Renderer
```

## Build, run, and test

```bash
# install: LÖVE 11.x (https://love2d.org) and busted (Lua test runner)
luarocks install busted          # or: apt install love lua-busted

# run
love .                           # or: make run
love . 12345                     # fixed RNG seed
make smoke                       # headless: 900 frames of scripted play under xvfb, prints a summary

# test (core logic, headless, no LÖVE needed)
busted                           # 66 tests
make test-all                    # same suite on LuaJIT, Lua 5.1 and Lua 5.4

# package a .love file into build/
make love
```

Controls: **WASD / arrows** move, **J / Z / Space** attack, hold **Shift / K** for bullet time, **P** pause, **F3** toggle the clock inspector, **R** play again after the run ends, **Esc** quit.

All 66 tests pass on LuaJIT, Lua 5.1 and Lua 5.4. The game itself was also run headlessly under a virtual display (`make smoke`).

## Project structure

```
main.lua                  # LÖVE callbacks: dt clamp, focus-loss pause, restart, --frames smoke mode
conf.lua                  # window and module config
Makefile                  # run / test / test-all / smoke / love
.busted                   # test runner config (adds src/ to the module path)
src/
├── core/
│   ├── timescale.lua     # clock tree, hit-stop, slow-motion ramps, reason-counted pause
│   ├── timers.lua        # after/every timers bound to clocks, carry-over, auto-cancel
│   ├── arena.lua         # the brawler: which state lives on which clock
│   ├── config.lua        # defaults and validation
│   └── rng.lua           # seeded MINSTD generator
└── platform/
    ├── input.lua         # keys -> {move_x, move_y, attack, focus}; CLI args
    └── renderer.lua      # procedural drawing, bullet-time tint, shake, clock inspector
tests/
├── timescale_spec.lua    # compounding, exact hit-stop at 30/60/144 FPS, ramps, release, pause reasons
├── timers_spec.lua       # clock-bound timing, carry-over, pause, removal, cancellation
├── arena_spec.lua        # local vs global freeze, knockback after freeze, buffering, bullet time, determinism
└── support_spec.lua      # config, rng, input mapping, arg parsing
```

## Possible extensions

- Per-hit hit-stop tables (light / heavy / counter-hit) and "shake the frozen victim" offsets, as in fighting games
- A fixed-timestep accumulator per clock, with render interpolation so slow motion stays smooth at 0.1x
- Time *rewind* on one branch of the tree by recording that branch's state each frame
- Animation curves for time scale (a hand-authored killcam profile) instead of in/hold/out ramps
- Sub-stepping at effect breakpoints so overlapping ramps integrate exactly
- Audio pitch and low-pass driven by `ts:scale("world")` so bullet time sounds slow too
