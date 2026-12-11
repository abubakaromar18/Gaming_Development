# 031 — Sprite Sheet Animator

> A clip-based sprite animator: frames come from a sheet, clips are data, and a frame-rate-independent playhead fires frame events (footsteps, sword hits) without ever skipping one.

**Stack:** Python + pygame · **Level:** Starter · **Track:** Graphics & Animation

## What it is

A pygame demo of a little sword-wielding hero whose six animations (idle, walk, attack, jump, hurt, roll) are all driven by one small `Animator`. The window shows three views of the same state:

```
┌──────────── stage ────────────┐  sprite sheet (live frame boxed in yellow,
│            "hit"              │  this clip's frames outlined in blue)
│          ___                  │  ┌──┬──┬──┬──┬──┬──┬──┬──┐
│   ⟋━━━━ (o )                  │  │id│id│id│id│  │  │  │  │  row 0 idle (ping-pong)
│         ┃██┃                  │  │wk│wk│wk│wk│wk│wk│wk│wk│  row 1 walk (loop)
│          ╱╲                   │  │at│at│[at]at│at│at│at│at│  row 2 attack (once → idle)
│ ─────────────────────────     │  │jp│jp│jp│jp│jp│jp│jp│jp│  row 3 jump (once → idle)
└───────────────────────────────┘  │hu│hu│hu│hu│ro│ro│ro│ro│  row 4 hurt / roll
                                   └──┴──┴──┴──┴──┴──┴──┴──┘
timeline: attack (once, 675 ms of frames)        cell width = frame duration
[16][17][ 18 (held 180 ms) |  ][19 ][20 ][21][22][ 23 ]
                           ↑ playhead  ▲swoosh ▲hit
```

The sheet is **painted procedurally** at startup from per-frame `Pose` values (no image files ship), and `--export-sheet hero.png` writes it out as a normal PNG. The clips live in [`src/sprite_animator/data/hero.json`](src/sprite_animator/data/hero.json):

```json
"attack": { "frames": "16-23", "fps": 16, "mode": "once", "next": "idle",
            "holds": { "2": 180, "7": 120 },
            "events": { "3": ["swoosh"], "4": ["hit"] } }
```

## Gaming technique

### Sprite sheets

A sprite sheet packs every frame of a character into one image laid out on a grid. The GPU (or SDL) binds one texture for the whole character, and an animation is reduced to a list of integers. [`core/sheet.py`](src/sprite_animator/core/sheet.py) maps an index to a source rectangle, including a **margin** around the grid and **spacing** between cells. Artists leave those gutters so that bilinear filtering or mip-mapping at a frame's edge doesn't sample the neighbouring frame ("texture bleeding"). This sheet uses a 2 px margin and 2 px spacing.

### Clips, holds, and play modes

A [`Clip`](src/sprite_animator/core/clip.py) is a list of sheet frames, a duration per frame, a play mode, frame events, and an optional follow-up clip:

| Mode | Order | Used for |
|------|-------|----------|
| `loop` | 0 1 2 3 0 1 2 3 … | walk/run cycles, spinning pickups |
| `ping_pong` | 0 1 2 3 2 1 0 1 … | breathing idles, flickering torches: twice the motion from half the frames |
| `once` | 0 1 2 3 3 3 … | attacks, jumps, deaths; reports `ClipFinished` and can chain to `next` |

Ping-pong doesn't repeat the end frames (`… 3 2 1 0 1 …`, not `… 3 3 2 …`), which would read as a hitch. Durations are stored **per frame**, not as one frame rate, so an animator can *hold* a key pose: the attack's wind-up (position 2) lasts 180 ms where its other frames last 62.5 ms. That anticipation beat is a staple of game feel in fighting games and action platformers. In the data you write `fps` and override a few positions with `holds`.

### Frame events

Gameplay often has to happen on a particular frame, not when the animation starts: the footstep sound when the foot touches the ground, the hitbox on the frame the blade connects, the dust puff on landing. Engines expose this as frame events or *animation notifies* (Unity's Animation Events, Unreal's AnimNotifies, Aseprite tags exported to engines). Here a clip maps positions to event names, and `Animator.update(dt)` **returns** the events whose frame the playhead entered during that update.

### The playhead: three rules

[`core/animator.py`](src/sprite_animator/core/animator.py) is under 200 lines and follows three rules:

1. **Accumulate time, not frames.** `update(dt)` adds `dt × speed` to the time spent in the current frame, then subtracts whole frame durations and carries the remainder. A 12 fps walk advances the same at 24, 60, or 240 Hz. A test drives identical clips at five refresh rates, and with random jittery `dt`, and checks the events and final frame are identical.
2. **Never skip an event.** A 450 ms hitch during an attack crosses the held wind-up and the "hit" frame in one call. Every crossed frame still fires, in order. Engines that only look at "which frame am I on now?" drop hits on slow machines.
3. **Bound the catch-up.** After a huge `dt` (a breakpoint, an alt-tab), a looping clip delivers at most one cycle's events. The remaining whole cycles are skipped with a `divmod` and reported as a single `ClipLooped(count=250)` instead of 500 footsteps at once.

When a `once` clip ends, the leftover time flows into its `next` clip in the same update, so `attack → idle` happens without losing a frame. The loader rejects `next` chains that loop (`a → b → a`), because a cycle of "once" clips is really a loop, and an acyclic graph guarantees that one `update` always terminates.

`play("walk")` is a no-op if walk is already running, so game code can call it every frame while a key is held without restarting the cycle (`restart=True` forces it). `play` also returns the events of the clip's first frame.

## Software engineering concepts

- **Pure core, thin shell.** `core/` has no pygame import and never reads the clock. `platform/app.py` turns `Clock.tick` into `dt` and keys into `play()` calls. `platform/renderer.py` only reads `Animator` and `SheetLayout`. All 97 tests run without a display except a small smoke test that uses SDL's dummy driver.
- **Events as return values.** `play` and `update` return `FrameEvent`, `ClipLooped`, and `ClipFinished` values instead of invoking callbacks. The animator has no side effects, tests assert on lists, and the caller decides whether a "hit" plays a sound, opens a hitbox, or shows the floating label in this demo (`EventFeed`).
- **Immutable value objects.** `SheetLayout`, `Clip`, and the events are frozen dataclasses. The event table is wrapped in `MappingProxyType`, so one `Clip` can be shared by many animators (a crowd of enemies) without one of them mutating it.
- **Validate at the boundary.** `library.py` turns JSON into typed objects once and names the bad field in every error: `clips.attack.holds.9: position is outside 0..7`, `clips: clip transitions form a cycle: a -> b -> a`. Unknown keys are rejected rather than ignored, so a typo like `"fsp"` fails loudly. Twenty-four parametrized tests pin these messages.
- **Positions, not sheet indices.** Events and holds are keyed by position in the clip. Re-packing the art into a different sheet only changes `frames`.
- **Data-driven content.** New clips are JSON edits. Run with `--clips my_clips.json` to try them without touching code.

**Trade-offs**
- Accumulated float seconds are simple and accurate enough for animation, but a frame that ends *exactly* on a boundary can land either side of it depending on rounding. Integer microseconds or ticks would make boundaries exact at the cost of conversions everywhere. The determinism tests deliberately stop mid-frame.
- Returning events means the caller has to route them. Callbacks would be less code at the call site but hide control flow and make re-entrancy (a callback that calls `play`) tricky.
- Capping catch-up at one cycle drops events from skipped cycles. That's right for footsteps and wrong for something like "spawn a projectile every loop", which would need to read `ClipLooped.count`.
- Per-frame durations cost one float per frame compared with a single fps, but they make holds possible without duplicating frames in the sheet.
- The procedural art keeps the repo asset-free, but the poses are tied to this 8×5 layout. A real pipeline would export the sheet and the JSON together from a tool like Aseprite.

## Architecture

```mermaid
flowchart LR
  JSON[(hero.json)] --> Loader[library.parse_library<br/>validate + check next-graph]
  Loader --> Layout[SheetLayout]
  Loader --> Clips[Clip x6]
  subgraph core [core/ - pure Python]
    Clips --> Animator
    Layout
  end
  subgraph platform [platform/ - pygame]
    Art[art.py<br/>Pose -> painted sheet]
    App[app.py loop]
    Renderer[renderer.py + EventFeed]
  end
  Layout --> Art
  Keys[keyboard] --> App
  Clock[Clock.tick] --> App
  App -->|play name / update dt| Animator
  Animator -->|FrameEvent, ClipLooped, ClipFinished| App
  App --> Renderer
  Animator -->|sheet_frame, position, time| Renderer
  Layout -->|frame_rect| Renderer
  Art --> Renderer
```

## Build, run, and test

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

sprite-animator                         # or: python -m sprite_animator
sprite-animator --speed 0.25            # slow motion to watch holds and events
sprite-animator --clips my_clips.json   # your own clip definitions
sprite-animator --export-sheet hero.png # write the generated sheet and exit

pytest                                  # 97 tests; the core needs no display
```

Controls: **1–6** play idle/walk/attack/jump/hurt/spin, **Space** pause, **+ / −** speed, **R** restart the clip, **Esc** quit. `--frames 600` runs a seeded autopilot at a fixed 1/60 s and exits; the smoke test uses it with SDL's dummy video driver.

## Project structure

```
src/sprite_animator/
├── core/
│   ├── sheet.py       # SheetLayout: index -> Rect with margin and spacing
│   ├── clip.py        # Clip, PlayMode, holds, playback order, next-graph validation
│   ├── events.py      # FrameEvent, ClipLooped, ClipFinished
│   ├── animator.py    # the playhead: accumulate, fire crossed events, bounded catch-up, chaining
│   └── library.py     # JSON -> SheetLayout + clips, with field-path errors
├── data/
│   └── hero.json      # the bundled sheet layout and six clips
├── platform/
│   ├── art.py         # Pose per cell, painted with pygame primitives
│   ├── renderer.py    # stage, sheet view, timeline, HUD, EventFeed
│   └── app.py         # main loop, keys, CLI, headless autopilot, sheet export
└── __main__.py
tests/
├── test_sheet.py          # rect math, gutters, no overlaps, validation
├── test_clip.py           # play orders, holds, validation, transition cycles
├── test_animator.py       # timing, events, frame-rate independence, catch-up, chaining, 20k-step soak
├── test_library.py        # bundled data, 24 error messages, file and JSON errors
└── test_platform_smoke.py # headless run, every used frame has pixels, PNG export
```

## Possible extensions

- Load sheets and tags exported from Aseprite (JSON array format) through the same loader
- Reverse playback (negative speed) and a `ping_pong_once` mode
- Per-frame metadata beyond events: hitboxes, pivot/anchor points, and root-motion offsets
- Cross-fade or "sync" transitions that start the next clip at the same normalized time (walk → run)
- An animation state machine on top of the animator (project 003's stack FSM) driven by gameplay parameters
- Batch many animators over one shared sheet and measure how many fit in a 60 fps frame
