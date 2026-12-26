# 046 — Game Feel Toolkit

> Screen shake, squash and stretch, hit flash, knockback and hit-stop as small, framework-free modules driven by named presets, plus a sandbox where each effect can be switched off to see what it adds.

**Stack:** Lua + LÖVE · **Level:** Starter · **Track:** Graphics & Animation

## What it is

A training room with a player and three dummies. Jab, smash and blast the dummies, jump around, and press **1–5** to turn each effect off and on. With everything off (**0**) the same hits feel like nothing happened. That before/after contrast is the point of the project.

```
 Game Feel Toolkit                              trauma
 [1] Screen shake      ON                       ███████░░░░   <- fill = trauma², outline = trauma
 [2] Squash & stretch  ON                       hits 14  FROZEN
 [3] Hit flash         ON
 [4] Knockback         ON
 [5] Hit-stop          ON                                        (whole world tilts and shifts)
                                         ╭─╮
                       ╭────╮  )        │█│  <- dummy: flashed white, stretched,
                       │ ▪▪ │   )       │█│     sliding right from the heavy hit
                       ╰────╯  )        ╰─╯
 ══════════════════════▔▔▔▔▔▔═══════════▔▔▔═════════════════════
   A/D move   Space jump   J light   K heavy   L blast   Tab demo
```

The HUD never shakes; only the world layer does.

## Gaming technique: "juice"

Game feel is the feedback that makes an action read as having weight. None of it changes the rules: a dummy takes the same hit with juice on or off. It changes how sure the player is that the hit landed, and how strong it felt. Talks like Jan Willem Nijman's *The Art of Screenshake* and Martin Jonasson and Petri Purho's *Juice It or Lose It* made the vocabulary standard; *Vlambeer* games, *Celeste*, *Hades* and *Hollow Knight* are textbook examples.

- **Trauma-based screen shake** (from Squirrel Eiserloh's GDC talk on camera math). Hits add *trauma* in [0, 1], trauma drains at a constant rate, and the visible shake is `trauma²`. A light hit (0.3) gives 9% shake and is barely felt; three quick hits stack into a big shake that still settles fast. The offset comes from smooth value noise (one channel each for x, y and roll), not a fresh random number per frame, so the camera wobbles instead of buzzing.
- **Squash and stretch** is the first of Disney's twelve animation principles. On jump the body snaps to 1.32× tall, on landing to 0.72×, and an underdamped spring brings it back with one small wobble. Width is always `1 / height`, so the area never changes and the body reads as soft rather than as resizing. *Celeste* sets its sprite scale the same way on jump and landing.
- **Hit flash**: the target turns pure white for a few frames, then fades. It is the clearest "you hit it" signal in a busy scene, and it costs no art.
- **Knockback** is set by designer numbers (distance and duration), not physics constants. Velocity decays exponentially, so the push is a hard jolt that eases out, and the exact integral is applied each step so it lands on the same pixel at 24 or 240 FPS. While the slide runs the body is in hit-stun.
- **Hit-stop** freezes the simulation for 50–120 ms on contact. The camera keeps shaking while the world is frozen, which sells the impact. (Project 021 covers time scaling in depth; here it is one channel of a preset.)
- **Input buffering**: a press is remembered for 150 ms, so an attack mashed during a freeze or just before the cooldown ends still comes out. Without it, juice makes controls feel *less* responsive.

## Software engineering concepts

- **Facade over small components.** Gameplay code makes one call, `feel:play("heavy_hit", dummy.body, dir, 0)`. `Feel` routes it to `Shake` (global), the hit-stop timer (global) and the target's `Body` (`Squash`, `Flash`, `Knockback`). Each effect component is under 100 lines and tested alone.
- **Data-driven presets.** `presets.lua` is a table of events (`jump`, `land`, `light_hit`, `heavy_hit`, `explosion`). Tuning is done in one place, and gameplay code says *what happened*, never *how it should feel*. A test checks that the presets escalate in every channel from light to heavy to explosion.
- **Validated configuration.** Every constructor checks its numbers and names the bad field (`preset typo has unknown field 'traumaa'`). Feel bugs usually show up as "something feels off", not as a crash, so this catches them early.
- **Designer-facing parameters.** The spring takes frequency and damping ratio, and knockback takes distance and duration. The code solves for stiffness, friction and launch speed.
- **Frame-rate independence by construction.** Knockback uses the closed-form integral, and the spring uses fixed substeps. Tests run them at several frame rates and compare.
- **Injected time and randomness.** Every `update` takes `dt`; noise lattices are filled from an injected MINSTD RNG, so a seed replays the exact same shake. A test plays two 20-second demo runs and compares the camera offsets.
- **Functional core, thin shell.** `src/core` never touches LÖVE. `main.lua` runs the core at a fixed 120 Hz step; `renderer.lua` reads state and draws it.
- **Accessibility as a feature switch.** Each effect can be turned off, and shake has an amplitude scale from 0 to 200%. Reduced-shake options are common in shipped games for motion sensitivity, and the same switches power the before/after comparison.

**Trade-offs**
- **Hits stack shake but not hit-stop.** Overlapping freezes use the longest one instead of the sum. Summing would make a three-dummy blast freeze for a quarter of a second, which feels like lag.
- **Only vertical scale is simulated.** Deriving width as `1 / height` keeps the area constant and halves the state, but it can't do sideways squash (a dash smear). A 2D spring would.
- **Knockback ignores collisions mid-slide.** Bodies are clamped to the walls, not bounced. Bouncing off walls (or wall-splat damage, as in fighting games) would need the slide to report its contact.
- **Value noise instead of Perlin noise.** It is simpler and has visible lattice regularity at low frequencies, which camera shake doesn't show.
- **A latest-hit-wins knockback.** A new hit replaces the current slide instead of adding velocity. It reads clearly in a brawler, but juggles in a fighting game would want accumulation.

## Architecture

```mermaid
flowchart LR
  Input[platform/input.lua<br/>keys -> controls] --> Arena
  Demo[core/demo.lua<br/>autopilot] --> Arena
  Arena[core/arena.lua<br/>player, dummies, attacks] -- "play(preset, body, dir)" --> Feel
  Presets[core/presets.lua<br/>data] --> Feel
  Feel[core/feel.lua<br/>facade, toggles, hit-stop] --> Shake[shake.lua<br/>trauma + noise]
  Feel --> Body[body.lua]
  Body --> Squash[squash.lua<br/>spring.lua]
  Body --> Flash[flash.lua]
  Body --> Knockback[knockback.lua]
  Arena --> Renderer[platform/renderer.lua]
  Feel -- "camera()" --> Renderer
```

One frame: `Feel:update(dt)` advances the shake by real time and returns how much simulation time to run (zero while frozen). The arena steps by that amount, applies buffered inputs, fires presets for events, and moves bodies by their knockback. The renderer applies `feel:camera()` to the world layer only, and draws each body pivoted at its feet with `squash:scale()` and `flash:amount()`.

## Build, run, and test

```bash
# install: LÖVE 11.x (https://love2d.org) and busted (Lua test runner)
luarocks install busted          # or: apt install love lua-busted

# run
love .                           # or: make run
love . 12345 --demo              # fixed seed, autopilot playing
make smoke                       # headless: the autopilot plays 3600 steps under xvfb

# test (core logic, headless, no LÖVE needed)
busted                           # 65 tests
make test-all                    # same suite on LuaJIT, Lua 5.1 and Lua 5.4
make lint                        # luacheck

# package a .love file into build/
make love
```

Controls: **A/D** or arrows move, **Space / W** jump, **J** light hit, **K** heavy hit, **L** blast, **1–5** toggle shake / squash / flash / knockback / hit-stop, **0** all on or off, **- / =** shake strength, **Tab** demo autopilot, **R** reset (keeps toggles), **Esc** quit.

All 65 tests pass on LuaJIT, Lua 5.1 and Lua 5.4, luacheck reports no warnings, and the game was run under a virtual display (`make smoke`).

## Project structure

```
main.lua                  # LÖVE callbacks, fixed 120 Hz step, meta keys
conf.lua                  # window and module config
Makefile                  # run / demo / test / test-all / lint / smoke / love
src/
├── core/
│   ├── feel.lua          # facade: play presets, toggles, hit-stop, camera offset
│   ├── presets.lua       # named events -> effect amounts, with validation
│   ├── shake.lua         # trauma-based screen shake
│   ├── noise.lua         # seeded smooth 1D value noise
│   ├── body.lua          # per-entity bundle: squash, flash, knockback
│   ├── squash.lua        # volume-preserving squash and stretch
│   ├── spring.lua        # damped spring with frequency / damping ratio
│   ├── flash.lua         # hold-then-fade hit flash
│   ├── knockback.lua     # distance/duration knockback with exact integration
│   ├── arena.lua         # the sandbox: movement, attacks, blast, input buffer
│   ├── demo.lua          # autopilot for attract mode and long tests
│   ├── config.lua        # tuning values and validation
│   ├── check.lua         # validators
│   └── rng.lua           # seeded MINSTD generator
└── platform/
    ├── renderer.lua      # procedural drawing; shake on the world, not the HUD
    └── input.lua         # keys -> controls, meta keys, CLI args
tests/
├── effects_spec.lua      # noise, shake, spring, squash, flash, knockback
├── feel_spec.lua         # presets, toggles, shake scale, hit-stop
├── arena_spec.lua        # jump/land, hits and misses, freeze, buffering, blast, autopilot replay
└── support_spec.lua      # rng, config, input
```

## Possible extensions

- **Directional shake**: bias the noise along the hit direction (a "kick") for recoil that points somewhere.
- **Sound hooks**: let presets name a sound and pitch-randomize it, the audio half of juice.
- **Particles and decals**: sparks on hit and dust puffs on landing, as two more preset channels.
- **Zoom punch and chromatic aberration**: a brief camera zoom on heavy hits, reusing the spring.
- **Curve editor**: tweak preset values live with sliders and write them back to `presets.lua`.
- **Rumble**: map trauma to gamepad vibration through the same intensity curve.
