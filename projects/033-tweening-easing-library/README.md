# 033 — Tweening & Easing Library

> A dependency-free tween engine in TypeScript: 31 easing curves, CSS-style cubic-bezier, yoyo and repeat, stagger, auto-overwrite, and nestable timelines you can scrub backwards, all built on one pure "where is the playhead?" function.

**Stack:** TypeScript · **Level:** Starter · **Track:** Graphics & Animation

## What it is

A small library (`src/core`, no runtime dependencies) plus a canvas playground that exercises it:

```
 easing gallery                         stage · backOut
 ┌──────┬──────┬──────┬─ ─ ─┐          ┌──────────────────────┐
 │linear│quadIn│quadOu│ ...  │          │         ●  ← click:  │
 │  ╱   │  _╱  │ ╭─   │      │          │      ╭─╮  ball tweens│
 │ ╱    │ ╱    │╱     │      │          │       ○   with the   │
 └──────┴──────┴──────┴─ ─ ─┘          │      selected curve   │
 timeline · repeat ∞ · yoyo             stagger · from: center
 ┌─────────────────────────────┐        ┌──────────────────────┐
 │      ▢ → pop (scale, spin)  │        │      • • • •         │
 │ ━━━━━━━|━━━━━━━━━━|━━●━━━━ │        │   • •       • •      │
 │       pop        dash       │        │ • •           • •    │
 └─────────────────────────────┘        └──────────────────────┘
```

- **Easing gallery:** every curve plotted, with a dot riding it and a bar showing the raw output. Click one to select it.
- **Stage:** click anywhere and the ball tweens there with the selected easing. Click again mid-flight and the new tween takes over smoothly (auto-overwrite). `T` toggles slow motion via a per-tween `timeScale`.
- **Timeline:** a choreographed card animation (slide in, elastic pop, spin, hue shift, dash out, with a callback that flashes the panel) that loops forever with yoyo. Space pauses it and ← → scrub the playhead in both directions.
- **Stagger:** 18 dots bobbing as a wave. Click or press `S` to change where the wave starts (center, start, end, edges, or a seeded random order).

```ts
const engine = new TweenEngine();
engine.to(sprite, { x: 300, alpha: 1 }, { duration: 0.4, ease: easings.backOut });

engine.timeline({ repeat: Infinity, yoyo: true })
  .to(card, { x: 140 }, { duration: 0.6, ease: easings.backOut })
  .label("pop")
  .to(card, { scale: 1.6 }, { duration: 0.5, ease: easings.elasticOut })
  .to(card, { angle: Math.PI }, { duration: 0.5 }, "pop+=0.1")
  .call(() => sfx.play("whoosh"));

// in the game loop:
engine.update(dt);
```

## Gaming technique

A **tween** ("in-between") moves a value from A to B over time. An **easing function** decides *how* it gets there: it maps normalized time `t ∈ [0, 1]` to progress, so `quadIn` starts slow, `cubicOut` decelerates into place, `backOut` overshoots and settles, `elasticOut` wobbles like a spring, and `bounceOut` drops like a ball. Linear motion reads as robotic; an eased one reads as having weight and intent. That is why nearly every UI transition, pickup, damage number, camera move, and menu in a shipped game is a tween, and why engines ship a tween system (Unity's DOTween / LeanTween, Godot's `Tween`, GSAP in web games, Roblox's `TweenService`).

How the pieces work here:

1. **Easing families from one curve.** Each family (quad, cubic, quart, quint, sine, expo, circ, back, elastic, bounce) is written once as its "in" shape. `easeOut(f)(t) = 1 − f(1 − t)` rotates it 180°, and `easeInOut` plays `f` for the first half and its mirror for the second. The tests check that every out curve is exactly the point reflection of its in curve, and every inOut passes through (0.5, 0.5). Endpoints are pinned so that `ease(1) === 1` exactly. Without that, `1 − cos(π/2)` ends at 0.9999999999999999.
2. **Cubic Bézier.** `cubicBezier(x1, y1, x2, y2)` matches CSS. The curve is parametric, so evaluating it at time `t` means solving `x(s) = t` first: up to 8 Newton steps, falling back to bisection where the slope is too flat for Newton to be safe (for example, `cubicBezier(0, 1, 0, 1)`).
3. **Timing math.** `sampleTiming(timing, time)` answers "which pass are we on, and where in it?" for any time, handling delay, repeat count, `repeatDelay` gaps (hold at the end), and yoyo (odd passes run backwards). It snaps to the exact final frame, so a 10-minute loop doesn't end on 0.9999.
4. **Seek, not step.** A tween never accumulates anything. `render(time)` computes the whole pose from `time`, so stepping at 30, 60, or 144 Hz gives identical values at the same moment (tested), and scrubbing backwards is free.
5. **Lazy start values.** Start values are read from the target when the tween *starts* (after its delay), not when it is created. That makes `.to(x: 100).to(x: 0)` sequences chain naturally: the second tween starts from wherever the first actually ended.
6. **Timelines.** Children are placed with GSAP-style positions (`"<"`, `">"`, `"+=0.2"`, `"label+=0.5"`). When seeking, children that haven't started are rewound first (latest first), then started children render in start order. With that order, consecutive tweens on the same property show the right value when scrubbing in either direction, which a test checks with a randomized seek order.
7. **Stagger.** `stagger(count, each, { from })` turns a group into a wave: each item's delay is its distance from the origin, optionally reshaped by an easing. The random order is a Fisher–Yates permutation from an injected seeded RNG, so delays stay evenly spaced and reproducible.
8. **Auto-overwrite.** Starting `x` on a sprite whose `x` is already being tweened would make the two fight every frame (the classic "jittery double-click" bug). With `overwrite: true`, the engine strips the contested properties from the older tween and kills it if it has none left. Unrelated properties keep animating.

## Software engineering concepts

- **Pure core, impure shell.** Easing, timing, and stagger are pure functions. `Tween` and `Timeline` mutate only their target, and only through `render(time)`. Only `TweenEngine` accumulates time, and `main.ts` is the only file that touches the clock, DOM, or canvas. Time arrives as `dt`, and randomness as an injected `Rng`.
- **Composite pattern.** `Playable` is a two-member interface: `totalDuration` and `render(time)`. Tweens, callbacks, and timelines all implement it, so timelines nest and the engine treats a single tween and a 50-step cutscene the same way.
- **Shared timing logic over inheritance.** Delay/repeat/yoyo live in one function that both `Tween` and `Timeline` call, instead of a base class. A timeline gets repeat and yoyo "for free" by sampling its own timing and seeking children to the local time.
- **Fluent builder.** `Timeline.to/add/call/label` return `this`, so choreography reads top to bottom like a script. Positions are a tiny parsed DSL with clear errors (`cannot parse position "+=x"`, `unknown label "intro"`).
- **Type-level safety.** `NumericProps<T>` only allows the target's numeric keys, so `engine.to(sprite, { name: 1 })` fails at compile time. The constructor also validates at runtime (eagerly, so the stack trace points at the caller, not at frame 300).
- **Edge-triggered callbacks.** `onStart`, `onRepeat`, `onComplete`, and `call()` fire when the playhead *crosses* a point moving forward, using a little "was it already finished?" state. Seeking back and replaying fires them again, as you'd expect from a scrubbable timeline.
- **Robust iteration.** `update` iterates a snapshot and re-checks membership, so callbacks can safely start or kill animations mid-frame. New animations begin on the next frame.
- **Benchmarks as tests.** A stress test drives 5,000 staggered yoyo tweens to their exact end values and checks the per-frame cost stays within a frame budget.

**Trade-offs**
- *Seek vs. step.* Recomputing from absolute time is drift-free and scrubbable, but it means start values must be stable. Tweens therefore capture them once and keep them. If game code moves a sprite mid-tween, the tween overrides it on the next frame (use `overwrite` or `kill`).
- *Mutating targets vs. returning values.* Writing into the sprite object is the natural fit for game objects and avoids per-frame allocation, but it makes `Tween` stateful. A purely functional alternative (`valueAt(t)`) is easy to build on `sampleTiming` + an easing, and the gallery effectively does that.
- *Numbers only.* Colors, vectors, and strings are tweened as their numeric components (the demo tweens `hue`). A plugin layer of interpolators (`lerpColor`, `slerp` for rotations) would generalize it at the cost of a bigger API.
- *Linear scans.* The engine and overwrite use arrays and `filter`. That's fine for thousands of tweens. An engine with 100k tweens would index tweens by target and use swap-remove.
- *Infinite children.* An infinitely repeating tween inside a timeline would give the timeline no end, so it is rejected. Repeat the timeline instead.

## Architecture

```mermaid
flowchart LR
  Loop["main.ts: rAF loop, clamped dt"] -->|"update(dt)"| Engine[TweenEngine]
  Input[pointer / keys] --> Loop
  Engine -->|"render(time)"| Playable{{Playable}}
  Playable --> Tween
  Playable --> Timeline
  Timeline -->|"render(local − start)"| Playable
  Tween --> Timing["timing: sampleTiming()"]
  Timeline --> Timing
  Tween --> Easing["easing: curves, cubicBezier, steps"]
  Stagger["stagger(count, each, from, rng)"] -->|delays| Loop
  Tween -->|writes numbers| Targets[(sprite / card / dots)]
  Targets --> Draw["view/draw → Canvas"]
```

## Build, run, and test

```bash
npm install
npm run dev     # playground at http://localhost:5173
npm test        # 132 unit tests (Vitest), including a 5,000-tween stress test
npm run build   # typecheck + production bundle
```

Controls: click a curve to select it · click the stage to move the ball · `T` slow motion · Space pauses the timeline, ← → scrub it · click the stagger panel or press `S` to change the wave origin.

## Project structure

```
src/
├── core/
│   ├── easing.ts    # 31 named easings, in/out/inOut combinators, cubicBezier, steps
│   ├── timing.ts    # delay / repeat / yoyo / repeatDelay → sampleTiming (pure)
│   ├── tween.ts     # Playable interface, Tween: lazy from, callbacks, release
│   ├── timeline.ts  # Timeline: positions DSL, labels, call(), seek ordering, nesting
│   ├── engine.ts    # TweenEngine: dt, timeScale, pause/seek/complete, overwrite
│   ├── stagger.ts   # stagger delays from start/end/center/edges/index/random
│   ├── rng.ts       # seeded mulberry32
│   └── index.ts     # public API
├── view/
│   ├── layout.ts    # panel rectangles and gallery hit-testing (pure)
│   └── draw.ts      # canvas drawing of the gallery, stage, timeline, stagger
└── main.ts          # browser shell: input → tweens, rAF loop
tests/
├── easing.test.ts   # endpoints, symmetry, monotonicity, CSS 'ease' reference values
├── timing.test.ts   # delay, yoyo, repeatDelay, final-frame snap; stagger; rng
├── tween.test.ts    # seek idempotence, lazy from, rewind, callbacks, validation
├── timeline.test.ts # every position form, random-order scrubbing, nesting, yoyo
├── engine.test.ts   # frame-rate independence, timeScale, overwrite, stress test
└── layout.test.ts   # gallery hit-testing
```

## Possible extensions

- Interpolator plugins: colors in OKLab, 2D/3D vectors, quaternion slerp, and path following along a spline
- Spring physics tweens (`stiffness`, `damping`) that stay velocity-continuous when retargeted mid-flight
- Relative values (`x: "+=50"`) and `from()` / `fromTo()` constructors with immediate render
- A timeline editor: drag children on a track, export the choreography as JSON with easing names
- Reverse playback and `timeScale` per timeline, plus `onReverseComplete`
- Index the engine by target for O(1) overwrite, and add a benchmark comparing it with the array version
