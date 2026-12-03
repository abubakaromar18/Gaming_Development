# 023 — Frogger with Data-Driven Lanes

> Frogger where the board is a JSON file: every lane is a spawner configured by data, and a keyframed difficulty curve tightens traffic and thins out the river level by level.

**Stack:** Python + pygame · **Level:** Starter · **Track:** Foundations

## What it is

Guide the frog across five lanes of traffic and five lanes of river into the five home bays at the top. Cars and trucks kill on contact; logs and turtles carry you, and turtle groups periodically dive (they blink first). Fill all five bays to clear the level; the next level reads new speed, gap, and timer values off the difficulty curve. Everything you see is drawn procedurally with pygame shapes.

```
 SCORE 40   LIVES 2   LEVEL 1   speed x1.00  traffic gap x1.00
 ██████████████████████████████████████████████░░░  ← timer
 ▓▓[ ]▓▓[🐸]▓▓[ ]▓▓[ ]▓▓[ ]▓▓   goal: hedge + home bays
 ~~(=====)~~~~~~~~(=====)~~~~   river  → log
 ~~~~~~~~~~~~~~~~~~~~~~(o)(o)   river  ← turtles (dive)
 (=========)~~~~~(=========)~   river  → long log
 ~~~~(====)~~~~~~~~~~~(====)~   river  → log
 ~~~~~~(o)(o)(o)~~~~~(o)(o)~~   river  ← turtles (dive)
 ............................   median (safe)
 ---------[truck]------------   road   ← truck
 ------------ X [race]-------   road   → racecar   (X = splat)
 ---[car]----------[car]-----   road   ← car
 ---[trac]-----[trac]---[trac   road   → tractor
 [car]-----[car]-------[car]-   road   ← car
 ............................   start (safe)
```

The whole layout above is [`src/frogger/data/classic.json`](src/frogger/data/classic.json). A lane looks like this:

```json
{ "kind": "river", "sprite": "turtle", "direction": -1, "speed": 1.0, "length": 3, "gap": [1.5, 3.5],
  "dive": { "period": 7.0, "surfaced_fraction": 0.75, "warning": 1.0 } }
```

Pass `--level-file my_level.json` to play your own board without touching code.

## Gaming technique

### Lanes as data-driven spawners

Frogger's board is a stack of independent conveyor belts. Each lane has one job: keep a stream of movers flowing in one direction at one speed with some spacing. That makes it a natural fit for **data-driven design**: the code implements *one* generic spawner, and the level file supplies a row of parameters per lane (`kind`, `sprite`, `direction`, `speed`, `length`, `gap`, optional `dive`). Designers rebalance, reorder, or invent lanes by editing JSON, the way most shipped games tune spawn tables, wave definitions, and loot tables in spreadsheets or data assets instead of code.

The spawner in [`core/lane.py`](src/frogger/core/lane.py) has three tricks:

1. **Spacing is measured in cells, not seconds.** Each new mover is placed *exactly* `gap` cells behind the previous one, with `gap` rolled from `[min, max]`. A timer-based spawner ("every 1.5–3 s") spawns wherever the frame happens to land, so gaps jitter with frame rate and can't guarantee a frog-sized hole. Placing by distance makes traffic identical at 30 or 240 FPS (a test runs both and compares positions) and makes "the gap is never less than `min`" a hard invariant (a soak test checks it every frame).
2. **One travel coordinate for both directions.** Positions are converted to `s`, the distance travelled past the spawn edge. Left- and right-moving lanes are mirror images in `s`, so spawn/despawn logic is written once.
3. **Exact pre-warming.** A lane shouldn't start empty and fill up over ten seconds. Instead of simulating time, the constructor drops one mover just past the far edge and chains the rest back with rolled gaps, so the board is already in its steady state at t = 0.

The rules in [`core/game.py`](src/frogger/core/game.py) never mention cars or logs. They ask a road lane "does anything overlap the frog's hitbox?" and a river lane "is there a surfaced platform under the frog's center?". That's what lets data add new lane content freely.

### Diving turtles

A turtle group with a `dive` block cycles every `period` seconds: up for `surfaced_fraction` of it, then under. Each group gets a random phase so a lane never dives in unison. The last `warning` seconds above water are queryable (`is_about_to_dive`) so the renderer blinks them, which is the original game's tell.

### Difficulty curve

[`core/difficulty.py`](src/frogger/core/difficulty.py) holds a list of keyframes:

```
level   speed_scale   road_gap_scale   river_gap_scale   time_limit
  1        1.00           1.00              1.00             30
  3        1.25           0.85              1.15             28
  6        1.50           0.70              1.30             25
 10        1.80           0.60              1.45             22      (held from here on)
```

Levels in between are linear blends, so level 4 is a third of the way from 3 to 6. Two different gap scales are needed because on the road movers are the *hazard* (smaller gaps are harder) while on the river they're the *safety* (bigger gaps are harder). Keyframes make the curve easy to read, easy to tweak, and easy to give a deliberate plateau or breather.

The loader **cross-checks the data against the curve**: if the tightest `road_gap_scale` would shrink any road's `min` gap below one cell, the level is rejected at load time, because some later level would be unwinnable. Data-driven systems need this kind of validation, since a typo in JSON is otherwise a bug nobody finds until level 9.

## Software engineering concepts

- **Data-driven design with a typed schema.** JSON is parsed once into frozen dataclasses (`LevelData`, `LaneSpec`, `DiveSpec`, `DifficultyCurve`). Past the parser, the code works with typed, validated objects and never touches raw dicts.
- **Validation with precise error paths.** Every failure names the field, e.g. `lanes[3].gap: min must be <= max, got [5.0, 2.0]` or `difficulty[1].level: must be an integer`. Booleans are rejected as numbers (`"speed": true`), mover fields on a `safe` lane are rejected rather than ignored, and a broken file reports the JSON line and column. 20 parametrized tests pin these messages.
- **Pure core, thin shell.** `core/` never imports pygame. `platform/app.py` turns the clock into `dt` and key presses into `Hop` values; `platform/renderer.py` reads state and draws. All rule and spawner tests run without a display.
- **Injected time and randomness.** `dt` is a parameter everywhere. One seeded `random.Random` derives a separate stream per lane (`Random(rng.getrandbits(64))`), so editing one lane's data doesn't reshuffle traffic in the others, and a seed plus an input script replays a whole session exactly (tested over 4,000 frames).
- **Events as return values.** `Game.update` returns `Hopped`, `Died(cause)`, `HomeReached`, `LevelCleared`, and `GameOver`. Sound, UI, or achievements (project 020) can subscribe without the rules knowing they exist, and tests assert on the event list directly.
- **Open/closed rendering.** Sprites are looked up by the lane's `sprite` string. An unknown name still renders as a plain block, so new lane content can be prototyped in data before anyone draws it.

**Trade-offs**
- Distance-based spacing gives exact, frame-rate-independent gaps, but a new mover can peek up to one frame's travel into view at spawn. A timer spawner hides that but gives up the gap guarantee.
- JSON with a hand-written validator keeps dependencies at zero and gives friendly messages. A schema library (pydantic, JSON Schema) would be less code at scale but adds a dependency and generic error text. Cross-field rules like the curve check need custom code either way.
- Linear keyframe interpolation is simple and predictable but has corners at each keyframe. An eased or exponential curve feels smoother but is harder for a designer to predict from the table.
- Per-lane RNG streams make lanes independent, at the cost of not being able to coordinate lanes (say, "never let both truck lanes block the same column"). That rule would need a board-level spawner.
- Hops are instantaneous grid moves with a short cooldown. That keeps collision simple and fair; animated hops with mid-air invulnerability would feel more like the arcade and need an extra state.

## Architecture

```mermaid
flowchart LR
  JSON[(level JSON)] --> Parser[level_data.parse_level_data<br/>validate + cross-check]
  Parser --> LevelData
  LevelData --> Curve[DifficultyCurve.at level]
  subgraph core [core/ - pure Python]
    Curve --> Game
    LevelData --> Game
    Game -->|one LaneSpec + Difficulty + RNG each| Lanes[Lane spawners]
    Lanes -->|hits / platform_under| Game
  end
  subgraph platform [platform/ - pygame]
    Keys[keyboard] --> App[app.py loop]
    Clock[Clock.tick] --> App
    Renderer[renderer.py]
  end
  App -->|dt, Hop| Game
  Game -->|events| App
  Game --> Renderer
  Lanes --> Renderer
```

## Build, run, and test

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

frogger                               # or: python -m frogger
frogger --seed 7 --level 6            # start further along the difficulty curve
frogger --level-file my_level.json    # play your own board

pytest                                # 75 tests; the core needs no display
```

Controls: **arrows / WASD** hop, **R** restart, **Esc** quit. `frogger --frames 900` runs a seeded autopilot for 900 frames at a fixed 1/60 s and exits; the smoke tests use it with SDL's dummy video driver, so they pass headless.

## Project structure

```
src/frogger/
├── data/
│   └── classic.json     # the bundled level: 13 lanes + difficulty keyframes
├── core/
│   ├── level_data.py    # schema dataclasses, validating parser, JSON loader
│   ├── difficulty.py    # Difficulty knobs + keyframed DifficultyCurve
│   ├── lane.py          # Lane spawner: distance-based spacing, pre-warm, dive cycle, queries
│   ├── config.py        # GameConfig: lives, cooldown, hitbox, scoring
│   └── game.py          # rules: hops, riding, hazards, bays, lives, timer, events
├── platform/
│   ├── renderer.py      # procedural drawing, HUD, dive blink, splat
│   └── app.py           # main loop, input -> Hop, CLI, headless autopilot
└── __main__.py
tests/
├── helpers.py           # a tiny hand-built level and mover-placement helpers
├── test_level_data.py   # bundled level, 20 validation errors, file errors
├── test_difficulty.py   # interpolation, clamping, validation
├── test_lane.py         # gaps, frame-rate independence, pre-warm, despawn, dives
├── test_game.py         # every death cause, riding, homes, level-up, replay, 20k-frame soak
└── test_platform_smoke.py
```

## Possible extensions

- Hot-reload the level file while the game runs, keeping the frog and score
- Per-lane difficulty overrides in data (e.g. a lane whose speed ramps faster than the rest)
- More lane content from data alone: crocodiles whose mouth is deadly, snakes on logs, bonus flies in empty bays
- A level editor that writes the JSON and runs the same validator live
- Record hops per frame and replay them (project 005) to compare difficulty curves on identical input
- A board-level spawner rule that guarantees a solvable path exists at every moment
