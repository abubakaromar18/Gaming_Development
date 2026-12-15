# 035 — Parallax Endless Runner

> An endless runner with eight seamless scenery layers that can't drift apart, and a speed ramp that can be solved for time, so obstacles are spaced in seconds and every run is beatable.

**Stack:** Lua + LÖVE · **Level:** Starter · **Track:** Graphics & Animation

## What it is

Dusk Runner: jump rocks, log piles and crates, duck under drones, and go as far as you can while the world speeds up from 290 to nearly 760 px/s. Dusk turns to night, dawn and day as you run. A bot plays behind the title screen.

```
 249 m  ▓▓▓▓▓▓░░░                                      best 412 m
    .      ☁           .          ☁        .      stars ×0.01, clouds ×0.05
        ╱╲___                ╱╲                   mountains ×0.10
  ___╱╲╱     ╲___╱╲___╱╲____╱  ╲____╱╲___         hills ×0.20, ×0.38
     ▲    ▲         ▲      ▲  ▲        ▲          trees ×0.62
  ~o/▲▲  ▲▲▲       ▲▲▲    ▲▲ ▲▲▲  ■   ▲▲▲         runner, obstacles
 ═╱╲══════════▟▙══════════════════■═══════════    ground ×1.00
 ,,|,  ,|,,   ,,|,,    ,|,   ,,|,,   ,|,,         grass ×1.55 (foreground)
```

Press **F3** for the layer inspector. It lists every layer's factor and wrapped offset, marks where looping tiles meet, and outlines the real hitboxes.

## Gaming technique: parallax scrolling and speed ramping

**Parallax** moves distant layers more slowly than near ones, which is how your eyes judge depth from a moving train. *Moon Patrol* (1982) made it famous in arcades, 16-bit consoles had hardware for several scrolling planes, and *Canabalt*, *Jetpack Joyride* and *Alto's Adventure* rely on it for their sense of speed. The details that make it convincing:

- **One number per layer.** A layer scrolls by `camera_x * factor`. Factors here grow roughly geometrically, because apparent speed falls off as 1/depth. Evenly spaced factors look like cardboard.
- **Seamless tiles.** The hills are fractal noise on a lattice that wraps around, so a tile's last vertex *is* its first vertex. There is no seam to hide.
- **Enough copies, and no more.** `ceil((view + offset) / period)` copies cover the screen at every offset.
- **Wrap before drawing.** GPUs use 32-bit floats. An unwrapped offset in the millions loses sub-pixel precision and the scenery starts to shimmer, so offsets are wrapped in double precision first.
- **Two kinds of layer.** Hills loop. Trees, clouds, stars and grass are placed by hashing their cell number, so they never repeat and need no storage.
- **Haze and a foreground.** Distant layers fade toward the sky color. Grass moves *faster* than the ground, but stays below the ground line so it never hides an obstacle.

**Speed ramping** keeps an endless game tense. The ramp here is an exponential approach to a cap: quick progress early, then a plateau a person can still play:

```
speed(t)    = max - (max - start) * e^(-t/tau)
distance(t) = max*t - (max - start) * tau * (1 - e^(-t/tau))
```

The classic bug is obstacle spacing. A 300 px gap is a full second of rest at the start but shorter than a single jump at top speed. This course is **authored in seconds and placed in pixels**: pick a rest time, ask the ramp where the runner will be by then, and put the obstacle there. Each gap is at least one full jump plus a reaction allowance.

The controls use the usual platformer kindnesses: hold to jump higher, a jump buffer for early presses, and a fast dive when you duck in the air.

## Software engineering concepts

- **Derived state instead of accumulated state.** A layer's position is a pure function of camera and time, not `x = x - speed * dt`. Distance is the exact integral of the ramp, not a running sum. Layers can't desynchronize, and any moment of a run can be tested without simulating up to it.
- **Hash vs. RNG.** Scenery is *random access* ("what is in cell 5000?"), so it uses a stateless hash. The course is *sequential*, so it uses a seeded RNG.
- **Fairness checked at startup.** `Config.build` works out from the jump arc that every obstacle can be cleared at the slowest speed, that drones can be ducked but not stood under, that obstacles are visible early enough at top speed, and that nothing can tunnel through the runner between steps. A bad tuning change fails immediately with a reason.
- **A bot as a test oracle.** `autopilot.lua` plays through the same controls as a person. A test has it play 40 seeds for four minutes each. The same module drives the title screen.
- **Data-driven layers.** `layers.lua` is a table; a new hill range is one row.
- **Functional core, thin shell.** `src/core` never touches LÖVE. The simulation runs at a fixed 120 Hz with interpolated drawing, and a test checks that 16 to 256 FPS end on exactly the same state.

**Trade-offs**
- **Closed form limits the ramp.** Slow-motion pickups or speed boosts that depend on the player would break `distance(t)`. They would need either a piecewise ramp or numeric integration, and the course would lose its exact look-ahead.
- **Inverting the ramp has no simple formula,** so `time_at` uses Newton's method. It runs only once or twice per obstacle, so the cost doesn't matter.
- **Guaranteed gaps rule out combos.** Each obstacle is its own problem. Hand-made patterns (duck straight into a jump) would be more varied, but each pattern would need its own fairness check.
- **Loops do repeat.** The mountains come back every 12,800 px of running. Giving each layer a different repeat distance hides it; generating hills in chunks would remove it at the cost of streaming meshes.
- **Scenery is recomputed every frame.** Hashing a few dozen cells is cheap. For thousands of props you would cache the visible range in a sprite batch.

## Architecture

```mermaid
flowchart LR
  subgraph core [src/core - pure Lua]
    Config[config: tuning + fairness checks] --> Game
    Ramp[ramp: speed, distance, time_at] --> Course[course: seconds to pixels]
    Ramp --> Game[game: fixed steps, collision]
    Rng[seeded rng] --> Course
    Course --> Game
    Runner[runner: jump, dive, duck] --> Game
    Bot[autopilot] -->|controls| Game
    Layers[layers table] --> Parallax[parallax: tiles + props]
    Hash[hash] --> Parallax
    Ridge[ridge: periodic noise]
  end
  subgraph platform [main.lua + src/platform - LÖVE]
    Keys[keyboard] --> Input[input]
    Renderer
    Palette[palette: time of day] --> Renderer
  end
  Input -->|controls| Game
  Game -->|interpolated distance, y, time| Renderer
  Parallax --> Renderer
  Ridge -->|one mesh per loop layer| Renderer
```

## Build, run, and test

```bash
# install: LÖVE 11.x (https://love2d.org) and busted (Lua test runner)
luarocks install busted          # or: apt install love lua-busted

# run
love .                           # or: make run
love . 12345 --inspect           # fixed seed, inspector open
make smoke                       # headless: the bot plays 3600 frames under xvfb

# test (core logic, headless, no LÖVE needed)
busted                           # 59 tests
make test-all                    # same suite on LuaJIT, Lua 5.1 and Lua 5.4
make lint                        # luacheck

# package a .love file into build/
make love
```

Controls: **Space / Up / W** jump (hold for height), **Down / S / Left Shift** duck or dive, **P** pause, **F3** layer inspector, **Esc** quit.

All 59 tests pass on LuaJIT, Lua 5.1 and Lua 5.4. The game itself was also run under a virtual display (`make smoke`).

## Project structure

```
main.lua                  # LÖVE callbacks and screens: title, playing, paused, crashed
conf.lua                  # window and module config
Makefile                  # run / test / test-all / lint / smoke / love
src/
├── core/
│   ├── parallax.lua      # scroll, tile coverage, hashed props
│   ├── layers.lua        # the scenery as data, back to front
│   ├── ridge.lua         # seamless silhouettes from periodic noise
│   ├── hash.lua          # stateless (seed, cell, channel) -> [0, 1)
│   ├── ramp.lua          # speed curve, its integral and its inverse
│   ├── course.lua        # obstacle generation with guaranteed gaps
│   ├── runner.lua        # jump, short hop, dive, duck
│   ├── game.lua          # fixed-step run, collision, crash coast
│   ├── autopilot.lua     # the bot
│   ├── config.lua        # tuning values and fairness checks
│   └── rng.lua           # seeded MINSTD generator
└── platform/
    ├── renderer.lua      # procedural drawing, HUD, layer inspector
    ├── palette.lua       # time-of-day colors
    └── input.lua         # keys -> controls; CLI args
tests/
├── parallax_spec.lua     # coverage, seams, precision, no pop-in, hash quality
├── course_spec.lua       # ramp math, gaps, unlocks, streaming, fairness checks
├── game_spec.lua         # jump feel, collisions, bot survival, frame-rate independence
└── support_spec.lua      # rng, input, palette
```

## Possible extensions

- Obstacle patterns with a per-pattern fairness check
- Pits and platforms, with coyote time (see project 015)
- Vertical parallax when the camera follows high jumps
- Ghost runs: store the seed and inputs, then race your best (see project 005)
- Saved high scores (see projects 018 and 022)
