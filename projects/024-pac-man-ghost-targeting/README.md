# 024 — Pac-Man Ghost Targeting

> Pac-Man with the arcade's ghost AI rebuilt rule by rule: four personalities that come from nothing more than choosing a different target tile, plus the scatter/chase/frightened timer that drives them. A live overlay draws every target.

**Stack:** TypeScript + Canvas · **Level:** Intermediate · **Track:** Foundations

## What it is

A complete, playable Pac-Man on an original 27×29 maze: dots, energizers, side tunnels, a ghost house, lives, levels, and an extra life at 10,000. The point is the ghosts. With targets on (press **T**), each ghost draws a dashed line to the tile it is steering toward, Inky's doubled vector from Blinky is drawn through its pivot, and Clyde's 8-tile "shy" circle follows him around. The HUD shows the current mode and how long it has left.

```
   How each ghost picks its target (Pac-Man ᗧ facing right):

                            [I]        Blinky → ᗧ itself
                         ╱             Pinky  → [P], 4 tiles ahead
                     ╱                 Inky   → [I]: the line from B
      · · · · · ᗧ · ◆ · [P]                    through ◆ (2 tiles ahead
                 ╱                             of ᗧ), doubled in length
             B                         Clyde  → ᗧ when 8+ tiles away,
                                               his corner when closer
```

The renderer draws exactly this on the live board: a dashed line from each ghost to its target square, Inky's line through the pivot, and Clyde's radius.

## Gaming technique

### One rule for movement, four rules for targets

Ghosts never path-find. At every tile centre a ghost does the same thing (`core/navigation.ts`):

1. It may **not reverse**.
2. Of the open exits left, it takes the one whose next tile is **closest in a straight line** to its target. Squared distance is enough to compare.
3. Ties go to **up, then left, then down, then right**.
4. On a few **no-up tiles** (above the house and above Pac-Man's start) it may not choose up.

Everything that makes the ghosts feel different is in `core/targeting.ts`:

| Ghost | Chase target | Effect |
|---|---|---|
| Blinky (red) | Pac-Man's tile | Pursues directly from behind |
| Pinky (pink) | 4 tiles ahead of Pac-Man | Ambushes from the front |
| Inky (cyan) | Double the vector from Blinky to the tile 2 ahead of Pac-Man | Flanks; unpredictable without seeing Blinky |
| Clyde (orange) | Pac-Man if ≥ 8 tiles away, otherwise his scatter corner | Charges in, then veers off |

Greedy steering toward a target is cheap: four distance checks per tile, no search, no memory. It is also **readable**. Players learn that Pinky can be baited by facing her, and that Blinky can be led around a block. A ghost using A\* would always be on the optimal route, which would make the game unfair and the ghosts indistinguishable.

The **overflow bug** is reproduced too. In the arcade, "N tiles ahead" when facing up also shifts N tiles to the left, because of a quirk in how direction vectors were stored. Pinky's and Inky's targets inherit it. It is on by default (`overflowBug` in `GameConfig`) because it is part of how the original plays.

### Modes: scatter, chase, frightened

- **Scatter/chase** alternate on a global timer (`core/schedule.ts`). Level 1 runs 7 s scatter, 20 s chase, 7, 20, 5, 20, 5, then chases forever. In scatter each ghost targets a corner *outside* the maze, which can never be reached, so the ghost circles the nearest block. This gives the player regular breathing room.
- **Every mode change reverses all roaming ghosts.** It is the only time they may reverse, and it is the player's tell that the mode changed.
- **Frightened** (after an energizer) ghosts reverse, turn blue, slow down, and pick exits pseudo-randomly. The arcade rolls a direction and, if it is blocked, tries the next in up/left/down/right order (`wander`). The scatter/chase timer is **paused** during fright and resumes afterwards. Eating ghosts in a row scores 200, 400, 800, 1600.
- **Eaten ghosts** become eyes that target the house door at high speed, glide in, revive, and come straight back out.

### The details that make it feel right

- **Cruise Elroy.** When few dots remain (20 and 10 on level 1), Blinky speeds up and keeps chasing during scatter. After a death this is suspended until Clyde has left the house.
- **Ghost-house release.** Pinky, Inky and Clyde leave in order. Only the first ghost still waiting counts dots, and it leaves at its level's limit (0 / 30 / 60 on level 1). After a death a shared counter releases them at 7, 17 and 32 dots instead. If Pac-Man stops eating for 4 seconds, the next ghost is pushed out anyway so the house can't be camped (`core/house.ts`).
- **Speed tables.** Pac-Man, ghosts, tunnel, fright and Elroy speeds, fright durations and schedules all come from per-level data (`core/levels.ts`), following the arcade's values. By level 17 energizers no longer frighten at all; ghosts just reverse.
- **Tunnels slow ghosts but not Pac-Man,** which is why the tunnels are an escape route.
- **Buffered turns.** Pac-Man remembers the last direction pressed and takes it at the first junction that allows it, so you can press early. He can reverse instantly mid-corridor; ghosts cannot.

## Software engineering concepts

- **Behaviour from data, not from code paths.** All four ghosts share one steering function and one movement function. Personality is a pure function `(ghost, self, mode, context) → Tile`. Adding a fifth ghost means writing one `switch` case, and testing a personality means asserting on a tile (`targeting.test.ts`), with no simulation needed.
- **Functional core, imperative shell.** `src/core/` has no DOM access. `main.ts` turns keys into a `PacInput` and the rAF clock into fixed 120 Hz steps; `render.ts` only reads state. All 95 tests run headlessly.
- **Serializable state.** All mutable data lives in `game.state`, a plain object. The schedule and house are plain data plus free functions rather than classes, so a snapshot is just `JSON.stringify(game.state)`. That is what the determinism test compares.
- **Injected time and randomness.** `update(dt, input)` never reads a clock. The seeded RNG only affects frightened wandering, and a test replays one minute of play twice from the same seed and input script and compares states byte for byte.
- **Robust stepping.** `advance()` makes a decision at *every* tile centre it crosses, so a fast actor or a long frame can't skip a junction. `update()` also splits long frames into substeps of at most `maxStepSeconds`, so Pac-Man and a ghost can't pass through each other in one step.
- **Events as return values.** `update` returns `dotEaten`, `ghostEaten { points }`, `modeChanged`, `pacDied`, `levelCleared`, and so on. Sound, UI and achievements (project 020) can listen without the rules knowing they exist.
- **Validated content.** `parseMaze` rejects ragged rows, unknown characters, missing or duplicate spawns, a house exit without a door under it, a house too small for three ghosts, and one-sided tunnels, each with a row and column. The default layout is stored as a left half and mirrored, so it is symmetric by construction; tests also prove it has no dead ends (a ghost that may not reverse always has a way on) and that every path tile is reachable.
- **Invariant soak test.** Ten simulated minutes under a pseudo-random autopilot check every step that every actor is on an open tile, the score never drops, the pellet counter matches the board, and no ghost ever reverses except on a mode change, energizer or death. That last check runs more than 100,000 times.

**Trade-offs**
- Ghosts decide at the centre of the tile they've *entered*. The arcade decides one tile ahead, which makes ghosts turn a hair earlier. Deciding on arrival is simpler to reason about and test; the difference is hard to notice in play.
- Collision is a distance check (0.6 tiles) between centres rather than the arcade's same-tile check, which famously lets Pac-Man occasionally pass through a ghost. Distance is fairer, but loses that quirk.
- Ghosts in the house glide along a fixed path instead of moving through the house with the normal rules. It looks right and keeps the house out of the maze graph.
- State is mutated in place for speed and simplicity. Project 001's immutable snapshots are cleaner for interpolation, but here the renderer only needs the current frame.
- Left out on purpose: bonus fruit, cutscenes, and the frame-skipping "Pac-Man pauses one frame per dot" detail.

## Architecture

```mermaid
flowchart LR
  Keys[Keyboard] -->|turn| Main["main.ts<br/>120 Hz fixed step"]
  Main -->|"update(dt, input)"| Game[PacmanGame]
  subgraph core [src/core: pure, no DOM]
    Game --> Motion["motion.ts<br/>advance / reverse"]
    Game --> Schedule["schedule.ts<br/>scatter ↔ chase"]
    Game --> House["house.ts<br/>release counters"]
    Game --> Levels["levels.ts<br/>speed & timing tables"]
    Game --> Target["targeting.ts<br/>4 personalities"]
    Target --> Nav["navigation.ts<br/>greedy steer / wander"]
    Nav --> Maze["maze.ts<br/>parsed layout"]
    Motion --> Maze
  end
  Game -->|events| Main
  Game -->|state, currentTarget| Render["render.ts<br/>canvas + target overlay"]
```

## Build, run, and test

```bash
npm install
npm run dev     # play at http://localhost:5173
npm test        # 95 unit, scenario and soak tests (Vitest)
npm run build   # typecheck + production bundle
```

Controls: arrows or WASD to move, **T** toggles the target overlay, **P** pauses, **Enter** restarts after game over.

## Project structure

```
src/
├── core/
│   ├── direction.ts   # Dir, tie-break order, tile math
│   ├── maze.ts        # layout parsing/validation, tunnel wrap, tile queries
│   ├── layout.ts      # the default maze (left half, mirrored)
│   ├── levels.ts      # per-level speeds, fright time, schedules, house limits
│   ├── schedule.ts    # scatter/chase timer
│   ├── targeting.ts   # Blinky, Pinky, Inky, Clyde, scatter corners
│   ├── navigation.ts  # greedy steering, no-up tiles, frightened wander
│   ├── motion.ts      # grid-locked movement shared by all actors
│   ├── ghost.ts       # ghost states, house paths, speed selection
│   ├── house.ts       # dot counters and idle timer for releases
│   ├── game.ts        # PacmanGame: rules, phases, events
│   └── rng.ts         # seedable PRNG (mulberry32)
├── render.ts          # procedural canvas drawing and target overlay
└── main.ts            # browser shell: keys, fixed-step loop
tests/
├── targeting.test.ts      # each personality, overflow bug, Elroy, corners
├── navigation.test.ts     # no reverse, closest exit, tie-break, no-up, wander
├── schedule.test.ts       # level 1 timings, multi-flip steps
├── levels-house.test.ts   # level tables, personal/global counters, idle release
├── motion-ghost.test.ts   # movement, tunnel wrap, reverse, house paths, speeds
├── maze.test.ts           # layout properties and validation errors
└── game.test.ts           # gameplay scenarios, determinism, 10-minute soak
```

## Possible extensions

- Bonus fruit with the arcade's per-level table and timer
- A "ghost lab" mode: drag Pac-Man and ghosts around a paused board and watch targets update
- Decide one tile ahead like the arcade, and A/B the feel against the current approach
- Ms. Pac-Man's semi-random scatter and multiple mazes loaded from data (see project 014)
- Record inputs and replay runs from a seed (see project 005)
