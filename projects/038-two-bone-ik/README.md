# 038 — Two-Bone IK

> Closed-form two-bone inverse kinematics with soft reach, driving procedural foot placement for a biped and a quadruped walking over seeded, infinite terrain, in a dependency-free Rust core.

**Stack:** Rust + macroquad · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

Two demos in one window (**Tab** switches):

- **Walk.** A stick-figure biped (or, with **C**, a four-legged critter) walks over rolling hills or uneven stairs. There are no walk-cycle keyframes: each foot stays planted until it has drifted too far, then arcs to a predicted landing spot on the real ground, and IK bends the knee to connect hip and foot. Press **F** to turn foot placement off. The feet then follow a plane locked under the pelvis, like a walk cycle authored on flat ground, and you can see them sink into slopes and hover over dips. **G** shows the debug view: reach circles, neutral foot spots, landing targets, and ground normals.
- **Reach.** A single arm chases the mouse. You can see the reachable annulus (inner and outer circles), the soft-reach band, the joint angles, and how far the hand falls short when the target is out of reach. **B** flips the elbow and **S** cycles the soft-reach amount.

```
  Foot placement: ON
  speed  170   terrain stairs (seed 7)   steps in air 1

                         O
                         |
                         |            ◯ reach circle (debug)
                         ●  pelvis drops so the planted
                        / \  foot below stays in reach
                       <   \
             swinging  /    \  planted
             foot ──► /      \___
                 ____╱          ‾‾‾‾‾|____
          ______|                         |_______
```

Everything is drawn with lines, circles and triangles. The terrain is generated from a seed, and there are no image or sound assets.

## Gaming technique

**Analytic two-bone IK.** Legs and arms are two-bone chains, and two bones are the one IK case with an exact closed-form answer. Once the target is chosen, the root, joint and end form a triangle whose three sides are all known: the two bone lengths and the root-to-target distance `d`. The law of cosines gives the angle at the root, `cos α = (u² + d² − l²) / 2ud`, and the bend at the joint, `cos β = (u² + l² − d²) / 2ul`. Rotate the upper bone by `α` off the root→target line, turn the lower bone back by `π − β`, and the end lands on the target. The answer is exact, takes constant time and needs no iteration. That's why Unreal's *Two Bone IK* node, Unity's `TwoBoneIKConstraint` and most in-house engines use it for feet and hands, and keep iterative solvers like CCD and FABRIK for longer chains such as tails and spines.

- **Bend choice and pole vectors.** Every reachable target has two mirror-image solutions, with the knee on one side of the line or the other. Engines choose between them with a *pole vector*: a point the knee should face. In 2D that becomes a side test: the sign of `(target − root) × (pole − root)`. When the pole sits exactly on the line, the previous bend is kept, so a knee never flips because of one degenerate frame.
- **Unreachable targets.** `d` is clamped to `[|u − l|, u + l]`. A target that's too far gets a straight limb pointing at it. A target that's too close gets a fully folded limb. Both cases return `reached = false`, and the solver needs no special-case branches for them.
- **Soft IK.** With hard clamping, the knee's angular speed grows like `1/√(max − d)` as the target nears full reach. The leg snaps straight in one frame, the familiar "knee pop". Soft IK (Andy Nicholas's formulation) replaces the last `s` units of reach with an exponential approach, `d' = (max − s) + s(1 − e^−(d − max + s)/s)`, which matches the hard curve's value and slope at the seam. The test `soft_reach_removes_the_knee_pop` measures the worst per-step change in knee bend while a target slides out through full extension. Soft IK cuts it by more than 10×.

**Procedural foot placement.** This is the system that makes characters in *Rain World*, *Overgrowth*, *Grow Home* and many indie spider and mech games walk believably over any terrain. Each frame the walker does five things:

1. Moves the pelvis horizontally.
2. Advances swinging feet along a smoothstep path plus a `sin(πt)` lift arc. The landing spot is **re-predicted every frame** from the current velocity, so speeding up, slowing down and turning all land correctly.
3. Lifts any planted foot more than `step_threshold` from its neutral spot. The most-stretched foot goes first, and a foot only lifts if no leg it is *exclusive with* is already in the air. That exclusion list *is* the gait: a biped's legs exclude each other, and each of the quadruped's hips alternates its pair.
4. Sets pelvis height from the ground under the hips, then **crouches**. The pelvis eases down toward landing spots that would be out of reach, and is hard-clamped so every planted foot stays within `reach_margin` of full extension.
5. Solves every leg with the two-bone solver. The pole sits in front of the leg for human knees, or behind it for the critter's rear legs.

A planted foot never moves in world space, so **foot sliding is impossible by construction**. A test checks this every frame on both terrains for both creatures.

## Software engineering concepts

- **Functional core, imperative shell.** `src/core` has no dependencies: no window, no clock, no global RNG. `Walker::step(dt, throttle, &dyn Ground) -> Vec<WalkEvent>` is the whole simulation. The macroquad shell in `src/app` samples the keyboard and mouse, steps at a fixed 120 Hz, and turns `FootPlanted` events into dust puffs. The core builds and tests with zero third-party crates (`--no-default-features`).
- **Validate once, then trust.** `TwoBoneChain::new`/`with_softness` reject bad lengths and softness values, so `solve` has no error path and no `Result`. `WalkerConfig::validate` checks more than ranges. It rejects asymmetric or self-referencing exclusion lists, and stance geometry where a foot at the step threshold couldn't be reached from ride height (`UnreachableStance`). A bad tuning fails at construction with a readable message, rather than showing up as a jittery walk.
- **Dependency inversion for the world.** The walker only asks the ground for `height(x)` and `slope(x)`, through the `Ground` trait. The seeded `Terrain`, a `FlatGround` plane for tests, and the "foot placement off" mode (a plane that rides with the pelvis) all plug into the same trait, so the toggle is one line and not a second code path.
- **Stateless, seeded generation.** Terrain heights come from hashing `(seed, layer, lattice index)` with SplitMix64's finaliser, so the world is infinite in both directions, stores nothing, and is identical for the same seed. Hill layers use cosine interpolation with an analytic derivative, and a test checks the slope against finite differences.
- **State as an enum with data.** `FootPhase::{Planted, Swing { from, to, elapsed }}` means a planted foot can't carry a stale swing timer.
- **Frame-rate independence.** Pelvis smoothing uses `1 − e^(−rate·dt)` and speed changes use `move_towards`. Tests show the same distance and a step count within 10% at 30 Hz and 240 Hz, and bit-identical results for identical input scripts.
- **Property-style stress testing.** 100,000 random chains, roots and reachable targets are solved with both bend directions. Every one must hit the target and keep both bone lengths. A separate test feeds degenerate distances (0, 1e-7, exactly max, 1e6) and asserts no NaNs come out.
- **Trade-offs**
  - *Heightfield ground.* Querying the height at `x` is cheap and works with infinite terrain, but it can't represent overhangs or walls. A 3D engine would raycast down against level collision. The `Ground` trait is the seam where that would plug in.
  - *Swing path vs. obstacles.* A swinging foot follows the line between take-off and landing and never goes below the ground under it. On the stairs this means a foot can rise sharply when it crosses a tread edge. A look-ahead obstacle sweep would smooth that out, at the cost of several ground queries per foot per frame.
  - *Hard pelvis clamp.* The pelvis is smoothed, but the reach clamp is hard. Correctness (planted feet always reachable) wins over smoothness. Easing toward swing-leg landing spots ahead of time keeps the clamp from biting hard in practice.
  - *Swing overshoot.* When a step ends partway through a frame, the leftover time isn't carried into the stance phase. At 120 Hz that's under 8 ms of drift. The frame-rate test shows it doesn't matter at these speeds.
  - *Per-step allocation.* `step` returns a fresh `Vec<WalkEvent>`. It's tiny and keeps the API simple. A hot loop with hundreds of walkers would pass in a reusable buffer instead.

## Architecture

```mermaid
flowchart LR
  subgraph app["src/app (macroquad shell)"]
    Main["main.rs\nfixed 120 Hz loop, scenes, keys"]
    Render["render.rs\ncamera, terrain, legs, debug, dust"]
  end
  subgraph core["src/core (pure, no deps)"]
    Walker["walker.rs\nstep → swing → lift → pelvis → IK"]
    IK["two_bone.rs\nlaw of cosines, Bend, soft reach"]
    Config["config.rs\nLegSpec, gait exclusions, validation"]
    Ground["ground.rs\nGround trait, FlatGround"]
    Terrain["terrain.rs\nseeded hills + steps"]
    Rng["rng.rs\nSplitMix64, hash_unit"]
    Math["math.rs\nVec2, smoothstep, smoothing"]
  end
  Main -->|dt, throttle| Walker
  Main -->|mouse target| IK
  Walker --> IK
  Walker --> Config
  Walker -->|height, slope| Ground
  Terrain -. implements .-> Ground
  Terrain --> Rng
  Walker -->|WalkEvent| Main
  Main --> Render
```

## Build, run, and test

```bash
# run the demo (needs a desktop; macroquad pulls in no system libraries beyond GL/X11 on Linux)
cargo run --release
cargo run --release -- --seed 7      # reproducible terrain

# test the pure core: no third-party crates are compiled at all
cargo test --no-default-features

# lint everything, including the macroquad shell
cargo clippy --all-targets
```

Controls: **A/D** or arrows walk (hold **Shift** to walk slowly), **F** foot placement on/off, **C** biped/quadruped, **T** hills/stairs, **R** new seed, **G** debug overlay, **Tab** Reach demo (mouse moves the target, **B** flips the elbow, **S** cycles soft reach).

The test suite has 39 tests: unit tests inside the core modules, plus `tests/two_bone.rs`, `tests/walker.rs` and `tests/terrain.rs`. All of them run headlessly.

## Project structure

```
038-two-bone-ik/
├── Cargo.toml            # `gui` feature (default) gates macroquad
├── src/
│   ├── lib.rs
│   ├── core/
│   │   ├── two_bone.rs   # TwoBoneChain::solve, Bend, soft reach
│   │   ├── walker.rs     # procedural stepping, pelvis crouch, IK per leg
│   │   ├── config.rs     # WalkerConfig/LegSpec presets + validation
│   │   ├── ground.rs     # Ground trait, FlatGround
│   │   ├── terrain.rs    # infinite seeded heightfield
│   │   ├── rng.rs        # SplitMix64 + stateless hash
│   │   └── math.rs       # Vec2, smoothstep, frame-rate-independent smoothing
│   └── app/
│       ├── main.rs       # window, fixed-step loop, Walk/Reach scenes, input
│       └── render.rs     # camera, terrain mesh, bones, debug overlay, dust
└── tests/
    ├── two_bone.rs       # 100k-target stress test, bends, poles, soft reach, degenerate cases
    ├── walker.rs         # no sliding, feet on ground, gait exclusion, crouch, determinism
    └── terrain.rs        # seeding, continuity, analytic slope, validation
```

## Possible extensions

- **Foot rotation IK:** add a third "toe" bone aligned to the ground normal, with ankle limits, so the heel lifts before the toe on push-off.
- **Joint limits:** clamp the knee bend to an anatomical range and solve for the closest valid pose when the target needs more bend than that.
- **3D version:** the same triangle solve inside the plane spanned by the root, the target and a pole vector. This is how engines do it, with a quaternion for the bone twist.
- **Speed-adaptive gait:** scale `step_duration` and `step_threshold` with speed, and switch the quadruped's exclusion sets from walk to trot to gallop.
- **Look-ahead swing paths:** sweep the ground between the foot and its landing spot and lift over the highest point, so feet clear stair edges smoothly.
- **Hand IK in the Walk scene:** reuse `TwoBoneChain` for arms reaching toward ledges or swinging opposite the legs.
