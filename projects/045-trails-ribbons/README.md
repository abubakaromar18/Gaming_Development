# 045 — Trails & Ribbons

> Comet tails, laser streaks, and sword swooshes, all built the same way: time-stamped samples turned into a triangle-strip mesh.

**Stack:** TypeScript + Canvas · **Level:** Starter · **Track:** Graphics & Animation

## What it is

A small sandbox with three kinds of trail emitter:

- **The cursor.** Move the mouse and it leaves a ribbon in the current preset.
- **Projectiles.** Click to fire a burst of bouncing shots. Each one owns a trail that keeps fading after the shot expires.
- **A sword.** Press Space and the blade sweeps an eased arc, leaving the classic swoosh between its base and tip.

Keys 1–3 switch between the **comet**, **laser**, and **streamer** presets. **S** toggles spline smoothing, **W** shows the triangles, **O** turns on slow motion, and **P** pauses.

```
            ...::::::::...
         .:::::::::::::::::.          swoosh: a strip between the blade's
       .::::::::::::::::::::::.       base and tip, one vertex pair per sample
      .::::::::::::/:::::::::::.
                  ●────────────  blade
  ════════════════▶ comet trail: width and alpha fall off with age
```

## Gaming technique

A trail is **history plus a mesh**.

1. **Sample the emitter.** Every simulation step, the emitter reports where it is. `Trail` stores time-stamped samples in a ring buffer, oldest first. The newest sample is a *live head* that follows the emitter exactly. It is frozen, and a new head started, only once the emitter has moved `minSpacing` past the last committed sample. Slow emitters therefore don't create piles of near-identical points, and the head never lags behind the object.
2. **Age the samples.** Each sample's *life* runs from 0 (just emitted) to 1 (expired), measured against the trail's `lifetime`. Samples at life 1 are dropped. The alpha curves all reach zero there, so the tail shrinks without ever visibly popping.
3. **Smooth (optional).** A sword tip can move 40 px between 120 Hz steps, so the raw polyline would show corners. A **Catmull-Rom spline** passes through every sample and inserts extra points between them. Mirrored phantom points at the ends keep the end spans straight.
4. **Extrude into a triangle strip.** Each point becomes a left/right vertex pair, offset along the normal by half the width. Interior points use a **miter**, the bisector of the two segment normals, scaled by `1/cos` so the ribbon keeps its width around corners. The miter is clamped (`miterLimit`) so hairpins don't spike out to infinity. Consecutive pairs make quads, two triangles each.
5. **Shape it with curves.** Width and alpha are functions of life (`fadeOut`, `holdThenFade`, `pointedHead`). The same mesher draws a tapering comet, a hard-edged laser, and a streamer with a pointed head.

The **swoosh** is a variation on this. A blade already gives you both sides of the strip (its base and tip), so each sample stores an `Edge` and the mesh is exactly the area the blade swept, with no width needed. The swing uses `easeOutCubic`: most of the arc happens in the first few frames, which crowds the samples into the start of the swing and sells the impact.

Shipped games use this all over the place: Unity's `TrailRenderer` and Unreal's ribbon emitters, weapon trails in action games (Devil May Cry, Bayonetta, Hades), bullet tracers in shooters, and the ribbons behind cars in racing games.

## Software engineering concepts

- **Pipeline of pure functions.** `Trail.points(now)` → `smoothPath` → `buildRibbon` / `buildSwoosh` → `drawMesh`. Each stage takes data and returns data, so each one is unit-tested on its own. `meshing.ts` composes the stages.
- **Generics with a strategy object.** `Trail<P>` works for points and edges because it is given a `Metric<P>`. `smoothPath<P>` works for both because it is given a `Spline<P>` (`blend` + `mirror`). The sword and cursor share every line of history and smoothing code.
- **Data-oriented output.** `RibbonMesh` is a set of flat typed arrays (`positions`, `alphas`, `us`, plus a `Uint16Array` index buffer), laid out the way a GPU expects. The Canvas renderer reads them. A WebGL renderer could upload them unchanged.
- **Fixed-capacity ring buffer.** Trails push every step and expire from the front. `RingBuffer` keeps both ends O(1) and never reallocates, whereas `Array.shift()` would copy the array on every expiry.
- **Injected time and randomness.** `Scene.step(input, dt)` never reads the clock. Projectile spread comes from a seeded `mulberry32`. A test runs the same script twice and asserts identical state.
- **Validation at the boundaries.** Configs, styles, `dt`, and timestamps that go backwards all throw `RangeError` with a message, instead of producing NaN geometry several stages later.
- **Separation of look from motion.** `TrailConfig` (how a trail is sampled) is separate from `TrailPreset` (how it looks), and colours live in `view/looks.ts`. Switching presets changes how existing trails look without touching their history.

**Trade-offs**
- **Canvas 2D vs. WebGL.** Canvas has no per-vertex colour, so `drawMesh` sorts quads into 24 alpha buckets and fills each bucket as one path. That removes the anti-aliasing seams you get from filling quads one at a time (additive blending turns those seams into bright stripes). The cost is slightly banded alpha. WebGL would interpolate alpha per pixel and draw thousands of trails in one call.
- **Uniform vs. centripetal Catmull-Rom.** Uniform is cheaper and fine for evenly spaced samples. Centripetal parameterization handles very uneven spacing without overshoot or cusps, at the cost of a `sqrt` per span.
- **Miter clamping vs. round joins.** A clamped miter keeps the vertex count fixed (2 per point), but very sharp turns get pinched. Round or bevel joins look better and need extra vertices.
- **Mesh rebuilt every frame.** Simple and allocation-light at this scale. A game with hundreds of trails would write into a preallocated buffer and update only the head and tail.

## Architecture

```mermaid
flowchart LR
  Input[Pointer / keys] --> Scene
  RAF[requestAnimationFrame] -->|fixed 120 Hz steps| Scene["Scene.step(input, dt)"]
  RNG[mulberry32] --> Scene
  Scene --> Trails["Trail&lt;Vec2&gt; / Trail&lt;Edge&gt;<br/>(RingBuffer of samples)"]
  Trails -->|"points(now): life 0..1"| Smooth["smoothPath (Catmull-Rom)"]
  Smooth --> Mesh["buildRibbon / buildSwoosh<br/>miters, width & alpha curves"]
  Presets[TrailPreset + Curves] --> Mesh
  Mesh -->|"positions · alphas · indices"| Render["drawMesh (Canvas 2D)"]
```

## Build, run, and test

```bash
npm install
npm run dev     # play at http://localhost:5173
npm test        # 41 unit tests (Vitest)
npm run build   # typecheck + production bundle
```

## Project structure

```
src/
├── core/
│   ├── ring.ts        # fixed-capacity FIFO ring buffer
│   ├── trail.ts       # time-stamped samples, live head, lifetime pruning
│   ├── smoothing.ts   # Catmull-Rom resampling with mirrored end points
│   ├── ribbon.ts      # triangle-strip meshing: miters, curves, swoosh strips
│   ├── curves.ts      # width/alpha curves over life
│   ├── presets.ts     # comet, laser, streamer, swoosh styling
│   ├── meshing.ts     # trail → spline → mesh pipeline, Edge spline
│   ├── swing.ts       # eased sword swing producing a swept edge
│   ├── scene.ts       # demo world: cursor, bouncing projectiles, sword
│   ├── rng.ts         # seedable PRNG (mulberry32)
│   └── vec.ts         # 2D vector helpers
├── view/
│   ├── meshRenderer.ts # draws a RibbonMesh with alpha-bucketed paths
│   └── looks.ts        # colours
└── main.ts             # browser shell: input, fixed-step loop, HUD
tests/                  # ring, trail, smoothing, ribbon, curves, swing, scene
```

## Possible extensions

- A WebGL2 renderer that uploads `RibbonMesh` buffers directly, with a scrolling texture along `u` for energy or smoke trails
- Centripetal Catmull-Rom and round joins for very sharp turns
- Distance-based UVs so a repeating texture doesn't stretch as the trail grows
- Gaps in a trail (`cut()`) for teleports and respawns
- GPU instancing of hundreds of projectile trails, plus a benchmark comparing it with Canvas
