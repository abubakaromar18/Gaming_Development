# 039 — Procedural Creature Animation

> Lizards, snakes, and centipedes that walk with no keyframes at all: a follow-the-leader spine, FABRIK legs, and a gait planner that decides which foot lifts next.

**Stack:** TypeScript + Canvas · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A sandy terrarium seen from above. Two lizards, a snake, and two centipedes wander about, pause, and wander again. Hold the mouse button and the selected creature runs to the pointer; Tab picks a different one. Press **D** to see the machinery: spine joints, leg chains, each foot's rest spot, and the landing target of every step in flight.

None of it is animated by hand. Each creature is a few numbers (body widths, leg lengths, speed, turning circle), and the walk, the sway, and the slither all come from constraints solved every tick.

```
           rest spot ×    ×
                       \  /         head pulled toward the target
     tail ○─○─○─○─○─○─○─●─○─○─●═○ ◄── each joint dragged to exactly
                       /  \             `spacing` behind the one ahead
           planted foot ●    ● foot in the air, heading for its landing
```

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| Hold mouse | Call the selected creature | D | Constraint overlay |
| Tab | Select another creature | O | Slow motion |
| 1 / 2 / 3 | Spawn a lizard, snake, or centipede at the pointer | P | Pause |
| R | New terrarium (next seed) | | |

## Gaming technique: procedural animation

Keyframed animation replays motion someone authored. Procedural animation computes motion from rules, so it reacts to whatever the creature is actually doing: turning sharply, stopping halfway, being dragged somewhere unexpected. *Rain World*'s creatures, the spiders of *Grounded* and *Webbing Journey*, and the foot placement in most modern third-person games use the same building blocks as this project.

Every tick runs four stages in a fixed order:

1. **Steer the head.** Seek-and-arrive steering with limits. The head turns no faster than `maxTurnRate`, and no tighter than `minTurnRadius` at the current speed. Targets more than 60° off the nose make the creature slow down and pivot first. The head's direction also sways with distance travelled (`sin(2π · travelled / wavelength)`), which is the whole of the snake's slither.
2. **Follow with the spine.** Each joint is dragged toward the joint ahead and placed exactly `spacing` behind it (the distance constraint). Before placing it, the direction is clamped to within `maxBend` of the segment ahead (the angle constraint). One O(n) pass, exact, no iteration. The body is then a polygon: each joint offset sideways by its half-width, with round caps at the head and tail.
3. **Plan the gait.** A planted foot never moves. Once it is `stepThreshold` away from its rest spot under the hip, the leg *wants* to step. Legs belong to gait groups (diagonal pairs for the lizard, alternating sides for the centipede), and only one group is in the air at a time. Two overrides keep things sane: a leg far past the threshold, or one stretched to 96% of its length, steps immediately.
4. **Solve the legs with FABRIK.** Each leg is re-solved from the hip to the foot. Forward And Backward Reaching IK alternates two passes: drag the chain end-first onto the target, then root-first back onto the hip. Each pass only moves a joint along the line to its neighbour, so segment lengths are exact and there are no angles or matrices.

The details that make it look right:

- **Landing ahead.** A step aims where the rest spot *will be* when the foot lands, plus a little extra in the direction of travel. The foot then spends its stance sweeping from in front of the hip to behind it, instead of always trailing.
- **Retargeting in flight.** The body keeps turning while a foot is in the air, so every tick the landing spot is recomputed for the time remaining. Without this, a few percent of a wandering lizard's leg-ticks were over-extended; with it, none are.
- **Knees and elbows.** FABRIK bends to whichever side it converges on. Mirroring a chain's interior joints across the hip-to-foot line is an isometry that leaves both ends fixed, so the solver flips any leg that bends the wrong way. Lizard elbows point back and knees forward, as in real lizards.
- **Turning circle vs. spine.** If the head turns tighter than `spacing / maxBend`, the spine physically cannot follow its path. It is dragged sideways instead, and feet tear loose. Coupling the turn rate to speed (`speed / minTurnRadius`) fixed this. The spec validator now rejects any creature whose turning circle is tighter than its spine can bend.
- **Settling.** When a creature stops, the step threshold drops (to a quarter, for the lizard), so feet left mid-stride tidy themselves back under the body in a step or two.

## Software engineering concepts

- **Data-driven species.** A `CreatureSpec` is plain data: widths, legs, gait, locomotion. Lizard, snake, and centipede are three objects in `species.ts`, and nothing in the solver knows which is which. Their colors live separately in `view/looks.ts`, so the core never sees a color.
- **Validate at the boundary.** `validateSpec` rejects bad creatures up front with errors that name the field, such as `legs[2].rest: rest foot is 56.6 from the hip but the leg is only 31 long`. It also checks geometric invariants that would otherwise look like animation bugs:
  - `max(width) · maxBend < spacing`, or the inner flank folds through itself on tight curls (a test coils every species to its limit and checks the inside edge never runs backward)
  - `minTurnRadius ≥ spacing / maxBend`, or the head turns tighter than the body can follow
- **Pure decisions, stateful bodies.** `steer` and `chooseSteps` are pure functions over plain data, and they are tested exhaustively with tables of cases. `Spine` and `Leg` own their mutable state behind small methods. `Creature` only sequences the four stages.
- **Injected time and randomness.** Every update takes `dt`. Wandering takes a seeded RNG, and each creature gets its own stream split from the terrarium's, so spawning one more creature does not change where the others go. Two runs with the same seed and inputs produce bit-identical poses, and a test checks it.
- **Behavior-level tests.** 72 Vitest tests check properties, not implementation details: planted feet never move, feet stay within reach of their hips over minutes of random wandering, fewer than 1% of ticks break the gait, the lizard trots in alternating diagonal pairs, and a snake's body crosses its line of travel.

**Trade-offs**
- **FABRIK over analytic two-bone IK.** Project 038 solves two bones in closed form, which is exact and cheaper. FABRIK works for any segment count, warm-starts in one or two iterations, and its result is easy to reason about. The cost is no joint-angle limits, so knee direction is enforced after the fact by reflection.
- **Gait groups over phase oscillators.** Many engines drive legs from a clock (central pattern generators). Event-driven stepping adapts automatically to speed, turning, and stopping, but every gait has a top speed: one group's stride must cover the body's travel while the other group is in the air. The centipede's 32 legs saturated at 90 units/s, which the gait test caught, so it now tops out at 75.
- **Follow-the-leader spine over physics.** Verlet or rigid-body chains would add momentum and collisions. The kinematic chain cannot overshoot or explode, costs one pass, and is exactly the "body traces the head's path" look that reads as a living creature.
- **Top-down 2D.** Foot lift is a scalar the renderer shows as a bigger foot and a separate shadow. A side-on or 3D version would raise the foot along the arc and solve IK against terrain height.

## Architecture

```mermaid
flowchart LR
  Pointer[Pointer or Wanderer] -->|target| Steer
  subgraph Creature [Creature.update, per tick]
    Steer["steer()<br/>speed, turning circle, sway"] -->|head pose| Spine["Spine.follow()<br/>distance + angle constraints"]
    Spine -->|hips, rest spots| Gait["chooseSteps()<br/>groups, strain, emergency"]
    Gait -->|lift / retarget| Legs["Leg.advance()<br/>arc to landing"]
    Legs --> IK["solveFabrik()<br/>hip → foot, bend side"]
  end
  Spec[CreatureSpec data] -->|validateSpec| Creature
  Spine --> Outline["bodyOutline()"]
  Outline --> Render[Canvas renderer]
  IK --> Render
```

`src/core` has no DOM access and no colors. `src/game` holds the terrarium rules, also DOM-free and covered by tests. Only `src/view` and `src/main.ts` touch the browser. The simulation runs at a fixed 120 Hz step with an accumulator, independent of the display's frame rate.

## Build, run, and test

```bash
npm install
npm run dev     # play at http://localhost:5173
npm test        # 72 unit and behavior tests (Vitest)
npm run build   # typecheck + production bundle
```

## Project structure

```
src/
├── core/
│   ├── vec.ts          # immutable 2D vectors, angle wrapping
│   ├── rng.ts          # seedable PRNG
│   ├── spine.ts        # follow-the-leader chain with angle limits
│   ├── fabrik.ts       # FABRIK solver with bend-side control
│   ├── leg.ts          # planted/stepping foot, step arc, IK pose
│   ├── gait.ts         # which legs may lift this tick
│   ├── steering.ts     # seek, arrive, turning circle, pivot, sway
│   ├── wander.ts       # seeded autonomous targets with rests
│   ├── body.ts         # outline polygon from spine and widths
│   ├── spec.ts         # CreatureSpec and its validator
│   ├── creature.ts     # the four-stage update
│   ├── species.ts      # lizard, snake, centipede
│   └── index.ts
├── game/terrarium.ts   # residents, selection, pointer vs. wandering
├── view/               # ground, creature renderer, per-species looks
└── main.ts             # browser shell and fixed-step loop
tests/                  # vec, spine, fabrik, gait, steering, body, spec, creature, terrarium
```

## Possible extensions

- Metachronal waves for many-legged creatures: phase offsets along the body instead of two groups, lifting the centipede's speed limit
- Creature-to-creature avoidance, so residents step around each other instead of overlapping
- Terrain: obstacles that feet must not land on, with landing spots searched around the ideal one
- A side-on mode where the foot follows a true arc and IK plants it on uneven ground (combining this with project 038)
- Spring-damped secondary motion on tails and antennae
