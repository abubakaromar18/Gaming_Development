# 030 — Foundations Capstone: Mini 2D Engine

> A small, framework-free TypeScript engine (fixed-step loop, action input, scene stack, event bus, asset manager, draw lists, object pools) and *Rock Breaker*, a complete wrap-around arcade shooter built on top of it.

**Stack:** TypeScript + Canvas · **Level:** Advanced · **Track:** Foundations

## What it is

This project closes the Foundations track by putting the earlier ideas together into one reusable engine: the fixed-timestep loop (001), input mapping (002), scenes (003–004), seeded RNG and determinism (005), object pools (011), and the typed event bus (019). It then ships a game on it.

*Rock Breaker* is an Asteroids-style shooter. Turn, thrust, and shoot; large rocks split into two medium rocks, which split into two small rocks. Waves grow, an extra life comes every 10,000 points, and the best score is saved. Every asset is generated: rock outlines come from a seeded generator, the ship is a vector recipe rasterized once at load time, and sound effects are oscillator sweeps.

```
 ┌───────────────────────────────────────────────────────────┐
 │ 004120              BEST 012900                   WAVE 3  │
 │ ▲ ▲ ▲                                                     │
 │        ╱‾‾‾╲                                    ╱‾╲       │
 │       │     ╲__          ·  ·  ·                ╲_╱       │
 │        ╲______╱               ▶                           │
 │                            ░░                             │
 │   ╱‾╲            *  ·                         ╱‾‾‾‾╲      │
 │   ╲_╱          · ✶ ·                         │      │     │
 │                  ·                            ╲____╱      │
 └───────────────────────────────────────────────────────────┘
   scenes: loading → title → play ⇄ pause → game over → title
```

Controls: ←/→ or A/D turn, ↑/W thrust, Space/J fire, P/Esc pause, Q quit (while paused), M mute.

## Gaming technique: what an engine core actually does

A game engine is mostly plumbing that decides **when** things happen. Each subsystem here solves a timing or ownership problem that shows up in every shipped game:

| Subsystem | Problem it solves | Where it shows up in games |
|---|---|---|
| **Fixed-timestep loop** (`loop.ts`) | Physics that depends on frame rate; spiral of death after a hitch | Almost every action game; required for replays and lockstep netcode |
| **Render interpolation** (`render.ts`, `math.ts`) | Stutter when the sim rate and display rate differ | Unity's Rigidbody interpolation, Source engine, most fixed-step engines |
| **Action input with per-step edges** (`input.ts`) | Taps lost between steps; "pressed" firing twice when one frame runs two steps | Rebindable controls in any PC game; Unreal's Enhanced Input |
| **Scene stack with deferred transitions** (`scenes.ts`) | Pause menus over gameplay; mutating the scene list while iterating it | Godot's scene tree changes, Unity's additive scenes, menu stacks in console games |
| **Deferred event queue** (`events.ts`) | Listeners running mid-physics and seeing half-updated state | Achievement, audio, and UI systems in most engines |
| **Asset manager with typed handles** (`assets.ts`) | Stringly typed lookups; loading screens that can't say what failed | Unity Addressables, Godot `ResourceLoader`, any loading screen with a progress bar |
| **Draw list** (`draw.ts`) | Game logic coupled to one graphics API | Render command buffers in every modern renderer |
| **Object pools** (`pool.ts`) | GC pauses from short-lived bullets and particles; unbounded spawns | Bullet-hell games, particle systems, the original Asteroids' 4-shot limit |

The step pipeline is the heart of it:

```
frame(realSeconds)
  └─ accumulator += clamp(realSeconds)
     while accumulator ≥ dt:
        0. before-step hooks      replays/bots inject input on an exact step
        1. input.sample()         snapshot held/pressed/released for this step
        2. scenes.update(dt)      game logic; events are only *queued*
        3. events.flush()         audio/UI/flow react; may request scene changes
render()
  └─ scenes.render(drawList)      ctx.time.alpha = accumulator / dt
```

The demo game adds techniques of its own:
- **Toroidal space.** Positions wrap, and collision uses the shortest wrapped distance, so a rock straddling the right edge still hits a bullet near the left edge.
- **Wrap-aware interpolation.** If a body crossed an edge during the last step, the renderer snaps instead of lerping, so it doesn't streak across the playfield.
- **Frame-rate-independent drag.** Velocity is scaled by `e^(−drag·dt)` instead of a per-step constant.
- **Safe spawns.** New waves spawn away from the ship, and a respawn waits until the centre is clear.
- **Juice on a budget.** Explosion and exhaust particles come from a fixed pool and are dropped silently when it is full; bullets come from a pool of 8, which is also the game's shot limit.

## Software engineering concepts

- **Layered architecture.** `engine/` knows nothing about rocks; `game/` knows nothing about the DOM; `platform/` is the only code that touches `window`, canvas, `localStorage`, or Web Audio. Dependencies only point inward.
- **Composition root.** `createGame()` builds the engine, registers loaders, wires the scene factory, and pushes the loading scene. The browser shell and the integration tests call the same function, so tests exercise the real wiring.
- **Ports and adapters.** `HighScoreStore` is a port with a memory adapter (tests) and a `localStorage` adapter (browser). Asset *kinds* work the same way: the core registers the pure `rockShapes` loader, and the browser registers the `sprite` rasterizer.
- **Typed handles with phantom types.** `defineAsset<Polygon[]>(...)` carries the asset's type in the handle, so `assets.get(ROCK_SHAPES)` returns `readonly Polygon[]` with no casts at call sites.
- **Typed event map.** `EventBus<GameEvents>` checks event names and payloads at compile time. Gameplay code only receives `EventSink<GameEvents>` (principle of least privilege: it can raise events but not subscribe).
- **Factory injection to break cycles.** Title → play → game over → title would be an import cycle; scenes create each other through an injected `SceneFactory` instead.
- **Lifecycle-owned resources.** `PlayScene` subscribes in `enter` and unsubscribes in `exit`; a test checks that no listener leaks after quitting.
- **Functional core, imperative shell (mostly).** Time is a parameter, randomness is an injected seeded RNG, and the clock is read only in `platform/main.ts`. Two tests prove determinism: the same seed and inputs give identical worlds, and 60 fps vs. jittery 30 fps give identical worlds.
- **Fail loudly, recover gracefully.** Invalid `dt`, double pool releases, empty-stack pops, runaway event cascades, and runaway scene transitions all throw with a clear message. Asset failures are collected and shown on the loading screen; storage failures fall back to an in-memory best.

**Trade-offs**
- The world is **mutated in place** (unlike project 001's immutable states). That keeps the 2,000-rock stress test cheap, but interpolation needs explicit `px/py` fields and snapshots must be taken deliberately.
- Collision is **brute force**, O(bullets × rocks). With at most 8 bullets that is fine; a bullet-hell game would add a spatial hash (see the Physics track).
- The **draw list allocates** a command object per draw call and sorts each frame. Simple and testable; a high-volume renderer would use typed-array command buffers.
- **Deferred events** add up to one step of latency between cause and reaction. Synchronous `emit` exists for cases where that matters.
- The asset manager has **no reference counting or concurrency limit**. Everything here loads in one batch at startup; streaming worlds would need both.
- `localStorage` writes are **synchronous**. Trivial for one number, but saves should move to IndexedDB or a worker as they grow (see project 018).

## Architecture

```mermaid
flowchart TB
  subgraph platform["platform/ (browser only)"]
    Main[main.ts: rAF + keyboard] --> Renderer[CanvasRenderer]
    Sprite[spriteLoader]
    Audio[SoundBoard]
    LS[LocalHighScoreStore]
  end

  subgraph engine["engine/ (pure)"]
    Engine --> Loop[FixedTimestepLoop]
    Engine --> Input[InputMapper]
    Engine --> Stack[SceneStack]
    Engine --> Bus[EventBus]
    Engine --> Assets[AssetManager]
    Stack --> Draw[DrawList]
    Loading[LoadingScene] --> Assets
  end

  subgraph game["game/ (pure)"]
    Create[createGame] --> Engine
    Scenes[Title / Play / Pause / GameOver] --> World[world.ts]
    World -->|enqueue| Bus
    Scenes --> Render[render.ts] --> Draw
  end

  Main -->|keyDown / frame / render| Engine
  Draw --> Renderer
  Sprite -. registered loader .-> Assets
  Bus -. events .-> Audio
  LS -. HighScoreStore .-> Scenes
```

## Build, run, and test

```bash
npm install
npm run dev        # play at http://localhost:5173
npm test           # 71 tests (Vitest): engine units, game rules, scene flow, determinism, stress
npm run bench      # micro-benchmarks for world update, event bus, pool, input, draw list
npm run build      # typecheck + production bundle (~30 kB, ~11 kB gzipped)
```

Benchmarks on the build machine: one world step takes about 4 µs with 10 rocks and about 0.11 ms with 2,000 rocks while firing continuously, far below the 16.7 ms frame budget. The stress suite runs five 20,000-step fuzzed games with random input and checks pool bounds, unique rock IDs, wrapped positions, and that every point scored matches a `rockDestroyed` event.

## Project structure

```
src/
├── engine/                 # reusable, framework-free engine
│   ├── engine.ts           # composes the subsystems into the step pipeline
│   ├── loop.ts             # fixed-timestep accumulator loop
│   ├── input.ts            # action bindings, per-step pressed/held/released
│   ├── scenes.ts           # scene stack, lifecycle hooks, deferred transitions
│   ├── events.ts           # typed event bus with deferred queue
│   ├── assets.ts           # typed handles, loaders by kind, load reports
│   ├── loadingScene.ts     # generic progress/failure loading screen
│   ├── draw.ts             # layered draw-command list + Renderer interface
│   ├── pool.ts             # fixed-capacity object pool
│   ├── math.ts             # wrap-around geometry and interpolation
│   ├── rng.ts              # seeded mulberry32
│   └── index.ts            # public API
├── game/                   # Rock Breaker, pure TypeScript
│   ├── createGame.ts       # composition root
│   ├── world.ts            # simulation: ship, rocks, bullets, particles, waves
│   ├── render.ts           # world → draw commands, with interpolation
│   ├── assets.ts           # manifest, procedural rock shapes, ship recipe
│   ├── config.ts           # tuning numbers
│   ├── types.ts            # actions, bindings, event map
│   ├── highScores.ts       # persistence port + memory adapter
│   └── scenes/             # title, play, pause, game over, factory deps
└── platform/               # browser adapters
    ├── main.ts             # rAF loop, keyboard, focus handling
    ├── canvasRenderer.ts   # Canvas 2D backend
    ├── spriteLoader.ts     # rasterizes sprite recipes at device pixel ratio
    ├── audio.ts            # event-driven synthesized sound
    └── localHighScores.ts  # localStorage adapter
tests/
├── engine/                 # loop, input, scenes, events, assets, pool, draw, engine pipeline
└── game/                   # world rules, end-to-end flow, determinism, stress
bench/
└── engine.bench.ts
```

## Possible extensions

- Replay recording: log `(step, key, down/up)` from `onBeforeStep` and play it back (project 005 shows the format)
- Gamepad support as a second input source feeding the same `InputMapper`
- A spatial hash broadphase for many-bullet modes
- Scene transition effects (fades, wipes) as transparent scenes pushed during `replace`
- A WebGL or terminal `Renderer` backend to prove the draw-list abstraction
- Hot-reloadable config and a debug overlay scene with `updateBelow` (project 028)
- UFO enemies with simple targeting AI and a hyperspace jump with risk
