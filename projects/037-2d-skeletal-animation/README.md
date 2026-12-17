# 037 — 2D Skeletal Animation

> A data-driven bone animation runtime, built from scratch: rigs load from plain data, clips blend in layers, and limbs bend as smooth skinned meshes.

**Stack:** TypeScript + Canvas · **Level:** Advanced · **Track:** Graphics & Animation

## What it is

Pip, a courier with a lantern for a head, walks, runs, jumps, somersaults, waves, and flinches along a dusk street lined with snapping potted vines. Pip is 21 bones, 10 short clips, and some polygons. There are no sprite frames.

Press **B** to see the bones, then the mesh wireframe. Click a bone to pause and drag it: everything below it in the hierarchy follows. Unpause, and the animation keeps playing with your adjustment on top.

```
                  head
                   │
                  neck
                   │        ┌ scarf1 ─ scarf2 ─ scarf3
   root ─ hips ─ spine ─ chest ── upperArm ─ forearm ─ hand   (near and far)
            └ thigh ─ shin ─ foot                             (near and far)
```

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| A/D or arrows | Move | B | Cycle overlay: none, bones, mesh |
| Shift | Run | O | Slow motion |
| Space | Jump, again in the air to flip | K | Swap skin |
| E | Wave (works while running) | P | Pause |
| F | Flinch | R | Reset dragged bones |

## Gaming technique: skeletal animation

Sprite sheets store every frame of every action as pixels. A skeleton stores a few numbers per bone at a few moments, and computes the rest. That makes animation small, smooth at any frame rate, and, most importantly, **combinable**: a wave can play over a run that nobody drew. Tools such as Spine and DragonBones bring this to 2D games, and every 3D character uses the same ideas.

Each frame goes through five stages:

1. **Sample.** Each clip has tracks of keyframes, such as "thigh rotation over time". A binary search finds the surrounding keys and a curve fills the gap: stepped, linear, cubic Bezier easing, or `smooth`, a Hermite spline whose velocity is continuous across keys and across the loop seam.
2. **Mix.** Layers combine clips. The body layer cross-fades whole poses, a masked layer overrides only the near arm, and additive layers stack breathing and hit reactions on top of anything.
3. **Forward kinematics.** Each bone's transform is relative to its parent, so `world = parentWorld × local`. Rotate the thigh and the shin and foot come along.
4. **Skin.** Rigid parts open gaps at elbows and knees. Each limb vertex instead follows up to two bones, weighted by its distance from the joint: `v' = Σ wᵢ · worldᵢ · inverseBindᵢ · v`.
5. **Draw.** Slots are painted back to front. Colors are looked up in a skin, so recoloring a character is one map swap.

The details that separate a demo from a usable runtime:

- **Phase-matched blending.** Walk and run cycles differ in length. Blended on a shared clock, their footfalls drift apart and average into a shuffle. The speed blend space advances one normalised phase for all gaits, so left foot always blends with left foot.
- **Planted feet.** A foot on the ground must slide backward exactly as fast as the body moves forward. The gaits are authored for 80 and 300 units per second, and a test plays them at those speeds and checks that the stance foot stays put.
- **Turning the right way.** Three cases pull in different directions:
  - *Inside a clip*, angles are never wrapped, so a key of -360° really is a somersault.
  - *Between clips*, rotation takes the short way round, so landing after a flip does not unwind it.
  - *During a fade*, both poses keep moving, and the "short way" can switch sides, which shows up as a 180° pop. Each fade therefore remembers which way every bone set out. The random-input test found this bug in an early version of this project.
- **Interruptible fades.** Starting a fade halfway through another fades from what is on screen. After four overlapping fades the stack is frozen into a single pose, which bounds the cost of button mashing.
- **Events on the timeline.** Footstep dust and vine bites come from markers in the clips, not timers in game code. They stay in sync at any playback speed.

## Software engineering concepts

- **Parse, don't validate.** `loadRig(unknown)` either returns a fully resolved `Rig` or throws a `RigError` naming the exact path, such as `clips.walk.bones.thigh.rotate[2]: key times must increase`. It catches unknown bones, cycles, and loops that jump at the seam. The per-frame code can then index arrays without defensive checks.
- **Flyweight.** The `Rig` (skeleton, clips, meshes) is immutable and shared. An `Animator` holds only what differs per character: playheads, fades, and matrices. All three vines share one rig.
- **Data-oriented layout.** Bones are topologically sorted once at load, and poses and matrices are flat `Float64Array`s. Forward kinematics becomes one forward loop with no recursion, and evaluation reuses its buffers.
- **Composite and strategy.** `ClipMotion`, `BlendSpace1D`, and `FrozenMotion` share a small `Motion` interface. Layers do not know whether they are fading one clip or a blend of three.
- **One representation for blending.** Clips sample to offsets from the bind pose. Override, additive, and hand-dragged adjustments all operate on that one form, and a bone no clip mentions rests at bind with no special case.
- **Half-open intervals.** Events fire in `[from, to)`. Consecutive updates share a boundary, so each event fires exactly once however time is sliced. A test compares thousands of uneven steps, including long hitches, with one giant step.
- **Gameplay leads, animation follows.** `Hero` owns position and velocity, and the blend space is driven by actual ground speed. Animation never moves the character.

**Trade-offs**
- **Linear blend skinning** is cheap and simple, but averaging matrices thins a joint at sharp bends. A test documents the effect. Corrective bones or dual quaternions (in 3D) reduce it, at a cost.
- **Matching speed to authored clips** keeps feet planted without root motion, but every new gait needs a measured speed. Root motion moves that responsibility into the clip and makes movement harder to tune.
- **Two influences per vertex** suit limbs. Organic shapes with many nearby bones would need four, and painted weights.
- **Two rig formats on purpose.** Snapvine is pure JSON, as an exporter would write. Pip is TypeScript data, so one leg can be authored and the other derived half a cycle later. Both go through the same loader.
- **Stateless sampling.** Every sample does a binary search. Caching the last key would save some work, but tracks here have under ten keys, and stateless sampling makes seeking and shared clips trivial.
- **`Float64Array` over `Float32Array`** uses twice the memory but avoids rounding on every store. A WebGL version would upload 32-bit matrices.

### Benchmarks

`npm run bench`, 200 characters of 21 bones each. One run on a shared cloud VM, so compare the ratios rather than the absolute times:

| Work | Mean |
|------|------|
| One clip: sample, mix, kinematics | 0.94 ms |
| Blend space + masked layer + additive layer | 1.81 ms |
| Skin all 6 meshes | 1.17 ms |
| Forward kinematics alone, sorted flat loop | 0.19 ms |
| Forward kinematics alone, recursive per bone | 0.85 ms |

## Architecture

```mermaid
flowchart LR
  Data["Rig data<br/>(JSON or TS)"] -->|loadRig| Rig["Rig<br/>shared, immutable"]
  Intent[HeroIntent] --> Hero
  Rig --> Hero
  Hero -->|play, setParameter| Layers
  subgraph Animator [Animator, one per character]
    Layers["Layers<br/>fade, mask, add"] -->|delta pose| Local["bind + delta"]
    Local --> FK["Forward<br/>kinematics"] --> Skin[Skin matrices]
  end
  Layers -->|events| World["World<br/>dust, bites"]
  FK -->|bone matrices| Renderer
  Skin -->|skinMesh| Renderer[Canvas renderer]
```

`src/core` has no DOM access and knows nothing about Pip. `src/game` is the demo's rules, also free of the DOM. Only `src/view` and `src/main.ts` touch the browser, and only `Camera` knows that canvas y points down.

## Build, run, and test

```bash
npm install
npm run dev     # play at http://localhost:5173
npm test        # 90 unit tests (Vitest)
npm run bench   # crowd benchmarks
npm run build   # typecheck + production bundle
```

## Project structure

```
src/
├── core/
│   ├── math.ts          # 2D affine matrices in flat arrays, angles
│   ├── skeleton.ts      # bone hierarchy, bind pose, masks
│   ├── pose.ts          # delta poses: blend, add, apply to bind
│   ├── kinematics.ts    # forward kinematics, aiming, picking
│   ├── track.ts         # keyframes and curves
│   ├── clip.ts          # sampling and timeline events
│   ├── motion.ts        # clip, speed blend space, frozen pose
│   ├── layer.ts         # cross-fading, masking, release
│   ├── animator.ts      # per-character pipeline
│   ├── mesh.ts          # limb mesh builder and skinning
│   ├── rig.ts           # the loaded rig
│   ├── rigSource.ts     # the authored format
│   ├── rigLoader.ts     # parsing with precise errors
│   ├── rigError.ts
│   ├── rng.ts           # seedable PRNG
│   └── index.ts         # public surface
├── game/                # hero controller, vines, dust, pose editor
├── rigs/                # pip.ts and snapvine.json
├── view/                # camera, backdrop, rig renderer
└── main.ts              # browser shell
tests/                   # kinematics, tracks, mixing, meshes, loader, gaits, game
bench/runtime.bench.ts
```

## Possible extensions

- Inverse kinematics to plant feet on slopes (project 038)
- Spring bones, so the scarf reacts to motion instead of playing keys
- Textured meshes in WebGL, with skinning in the vertex shader
- Draw-order and attachment tracks, for swapping hands or faces mid-clip
- A timeline editor that writes the JSON format
