# 050 — Spring-Based 2D Water

> A pool of water you can poke, rain on and drop things into: a spring-mesh surface, ballistic spray, and grid-sampled buoyancy that makes crates bob, planks tip over and anvils sink, with two-way coupling between bodies and waves, in a dependency-free Rust core.

**Stack:** Rust + macroquad · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A side-on pool. **Click** the surface to splash it (hold **Shift** to pull it up instead), **right-click** to drop a prop, **Space** to start rain. There are five props: a crate, a raft, a tall plank, a barrel and an anvil. They differ only in size and density, and the physics does the rest. The crate floats half under. The raft barely gets wet. The plank lands upright, wobbles, and tips onto its side. The anvil sinks and settles flat on the floor. Every impact sends ripples across the pool that bounce off the walls and rock everything else that's floating. **P** cycles the water between *calm*, *choppy* (barely damped) and *syrup* (thick, slow, little spray). **D** shows the debug view: each column's offset from rest, coloured by direction, and every body's buoyancy sample cells, shaded by how wet they are.

```
  water calm   right-click drops: plank (1-5)   bodies 4/24   spray 31

        ·   ˙  ·   °                     ·  spray: ballistic droplets
     ˙    °  ·   ˙                          that kick the surface when
  |         ┌──┐ ·  ˙               ˙       they fall back in           |
  |  ┌────┐ │  │        ════════               ╱‾‾‾╲                    |
  |~~│    │~│~~│~~~~~~~~════════~~~~~~~~~~~~~~╱     ╲~~~~~~~~~~~~~~~~~~~|
  |  └────┘ └──┘ <- plank about                 ripple from a splash   |
  |   crate       to tip over                   travelling at c        |
  |                                                                    |
  |                                    ┌───┐                           |
  |____________________________________│▓▓▓│___________________________|
                                        anvil
```

Everything is drawn with one triangle-strip mesh for the water, plus lines, triangles and circles. There are no image or sound assets.

## Gaming technique

**Spring-mesh water.** Fully simulating fluid (SPH, grid Navier–Stokes) is expensive and hard to make stable. A side-on game usually only needs the *surface*, and only as a heightfield: one height per x. So the surface is a row of columns, each a damped spring pulling back to rest height, joined to its neighbours by more springs. This is the technique behind the water in *Celeste*, *Ori*, *Rayman Legends* and countless indie platformers, made popular by Michael Hoffman's well-known tutorial. In this code each column feels:

```text
aᵢ = −k·xᵢ  +  s·(xᵢ₋₁ + xᵢ₊₁ − 2xᵢ)  −  d·vᵢ
     spring    neighbour springs       damping
```

The neighbour term is the discrete Laplacian, so with `k = 0` this *is* the finite-difference wave equation. Ripples travel at `c = spacing·√s`, and the test `wave_front_travels_at_spacing_times_root_spread` measures that. The `k` term adds a little dispersion so local bumps settle instead of sloshing forever. The end columns treat themselves as their missing neighbour, which makes the walls reflective, and waves bounce off them like they do off pool walls. Hoffman's original version runs a separate "spread" pass over velocities several times per frame. Writing it as one force law gives the same look, plus a stability condition and an energy you can test.

- **Stability, computed rather than tuned.** The stiffest mode is the alternating up-down sawtooth with `ω² = k + 4s`. Semi-implicit Euler is stable for `ω·h < 2`, so `WaterConfig::validate` rejects any `max_substep` above `1/ω`. That's half the theoretical limit, which leaves headroom for damping and coupling. An unstable tuning fails at construction with the limit in the message. It doesn't explode at runtime.
- **Symplectic integration.** Velocity is updated first, then position from the new velocity. This costs the same as plain Euler, but the undamped surface keeps its energy within ±3% over 20 s (tested) and doesn't blow up.
- **Tapered impulses.** A splash adds velocity under a raised-cosine window. A hard-edged impulse would inject the lattice's highest frequency, which shows up as jagged sawtooth noise and not a ripple.

**Spray.** A heightfield can't hold water that leaves the surface, so splashes are faked the way most 2D games do it. A hard impact throws ballistic droplets in a crown that opens outward, with more droplets for a harder hit. When a droplet falls back in, it hands a fraction of its speed to its column, and those small secondary ripples sell the effect. Rain is the same droplet type, dropped from the sky.

**Buoyancy by sampling.** Each body is cut into a grid of cells (8×4 by default). Each cell asks the surface how deep it is and gets pushed up by `ρ·g·wet_area` *at its own position*. The net force gives Archimedes' law. The *distribution* of those forces gives the righting torque, so stability emerges without any special-case code: a wide crate's centre of buoyancy moves outboard when it tilts and rights it (positive metacentric height), while a tall plank's doesn't, so it capsizes. Both behaviours are tests. A cell's wet fraction is linear in its depth across its vertical extent, so a level box's sampled area is *exact* at any waterline and buoyancy never pops as cells cross the surface. Floaters settle at exactly `draft = density × height`, also tested at three densities. Each cell's lift points along the surface normal `(−slope, 1)`, which makes floating crates slide down the face of a wave. Drag acts on velocity *relative to the water*, so a crate rides a swell rather than fighting it.

**Two-way coupling.** Bodies also push back on the water. Each wet cell nudges its column's velocity toward the body's own vertical velocity at that point, weighted by how much of the column the cell covers. A dropped crate shoves the water down and sends rings outward, and a bobbing one keeps making small waves until it settles.

## Software engineering concepts

- **Functional core, imperative shell.** `src/core` has no dependencies: no window, no clock, no global RNG. `Pool::step(dt) -> Vec<PoolEvent>` is the whole simulation. The macroquad shell in `src/app` turns clicks into `disturb`/`add_body` calls, steps at a fixed 120 Hz, and turns `Splash` events into cosmetic rings that live only in the shell. The core builds and tests with zero third-party crates (`--no-default-features`).
- **Injected time and randomness.** Time comes in as `dt`. The pool splits it into *equal* substeps no longer than `max_substep`, rather than using an accumulator with a remainder, so the core keeps no hidden time state between calls. The only RNG is a `SplitMix64` seeded at construction, which drives spray angles, speeds and raindrop positions. The same seed and inputs replay bit-for-bit (tested), and a different seed changes the spray.
- **Dependency inversion for the water.** Bodies only see the water through the `Surface` trait (`height_at`, `slope_at`, `velocity_at`). The buoyancy tests run against a `FlatSurface` plane, so Archimedes, capsizing and floor contacts are tested in isolation from the waves.
- **Deterministic phase ordering.** Inside a substep, every body reads the *same* unmodified surface. Coupling kicks are collected into a buffer and applied afterwards, and only then do the springs integrate. The result doesn't depend on the order bodies were added.
- **Validate once, then trust.** `PoolConfig::validate` checks ranges, sample-grid sizes, spray cone limits and the integration stability bound. `BodySpec` rejects degenerate boxes. After construction the step functions have no error paths. Runtime limits that *can* be hit, like a full pool, come back as a typed `ConfigError::TooManyBodies` that the shell shows on screen.
- **Bounded resources.** Spray has a hard budget (`max_alive`). New droplets are skipped once it's full, so a storm of clicks can't grow memory without limit. Per-substep scratch buffers (accelerations, buoyancy cells, coupling kicks) are reused, so a step with no events doesn't allocate.
- **Sequential-impulse contacts.** Walls and floor push penetrating corners out, then apply corner impulses with Coulomb friction for a few iterations. Acting at the corner, not the centre, makes a box that lands on one corner rotate flat by itself. Iterating stops two floor contacts from fighting each other through rotation.
- **Property and stress testing.** 45 tests in total. Among them: energy decreases under damping and is conserved without it, total momentum is conserved by the neighbour springs, ripples are symmetric, frame-size changes don't change the result, a 0.5 s frame stays stable, the surface never sinks through the floor, and a stress test runs 24 mixed bodies with rain and repeated slams for a simulated minute at uneven frame rates, checking that nothing goes non-finite, leaves the pool or falls through the floor.
- **Trade-offs**
  - *Heightfield vs. real fluid.* A heightfield can't overturn, break or pour, and droplets are a separate particle system that only reconnects through re-entry kicks. In exchange it's O(columns) per substep, unconditionally stable once validated, and trivial to render. SPH or a grid solver would cost orders of magnitude more, for effects a side-on platformer rarely needs.
  - *Explicit vs. implicit integration.* Semi-implicit Euler needs substeps for stiff springs (240 Hz here). An implicit solve would allow any step size but needs a tridiagonal solve each step and adds numerical damping. At 160 columns, substepping is cheaper and keeps the ripples crisp.
  - *Coupling without volume.* A floating body drags the water's velocity but doesn't displace its volume, so the waterline doesn't rise when you fill the pool with crates. Conserving volume would mean redistributing displaced height every step, which games almost always skip.
  - *Sampled buoyancy.* An 8×4 grid is exact for a level box and close for a tilted one. Exact polygon clipping against the piecewise-linear surface would be more accurate but costlier, and needs care where the surface crosses the box several times.
  - *Corner-only contacts.* Bodies collide with the pool, not with each other. Body–body collision needs a broadphase and a proper solver. That's a separate project's worth of work (see extensions).

## Architecture

```mermaid
flowchart LR
  subgraph app["src/app (macroquad shell)"]
    Main["main.rs\nfixed 120 Hz loop, input, presets, props"]
    Render["render.rs\nwater mesh, foam, bodies, spray, rings, debug"]
  end
  subgraph core["src/core (pure, no deps)"]
    Pool["pool.rs\nsubstep order, coupling, splash events"]
    Water["water.rs\nspring columns, Surface trait"]
    Body["body.rs\nsampled buoyancy, drag, contacts"]
    Drops["droplets.rs\nspray + rain, re-entry kicks"]
    Config["config.rs\npresets, stability bound"]
    Rng["rng.rs\nSplitMix64"]
    Math["math.rs\nVec2, substeps"]
  end
  Main -->|dt, disturb, add_body, rain| Pool
  Pool --> Water
  Pool --> Body
  Pool --> Drops
  Pool --> Rng
  Body -->|height, slope, velocity| Water
  Drops -->|re-entry Δv| Water
  Pool -->|PoolEvent::Splash| Main
  Main --> Render
  Config --> Pool
```

## Build, run, and test

```bash
# run the demo (needs a desktop; macroquad loads GL/X11 at runtime on Linux)
cargo run --release
cargo run --release -- --seed 7      # reproducible spray and rain

# test the pure core: no third-party crates are compiled at all
cargo test --no-default-features

# lint everything, including the macroquad shell
cargo clippy --all-targets
```

Controls: **left-click** splash (**Shift** to lift), **right-click** drop a prop, **1–5** choose crate / raft / plank / barrel / anvil, **Space** rain, **P** water preset, **D** debug overlay, **C** clear bodies, **R** reseed and reset.

All 45 tests ran and passed headlessly here, and the macroquad shell compiles and was checked under a virtual X display.

## Project structure

```
050-spring-based-2d-water/
├── Cargo.toml            # `gui` feature (default) gates macroquad
├── src/
│   ├── lib.rs
│   ├── core/
│   │   ├── water.rs      # spring columns, symplectic Euler, Surface trait, FlatSurface
│   │   ├── body.rs       # rigid boxes: sampled buoyancy, drag, corner contacts
│   │   ├── droplets.rs   # spray crowns, rain, re-entry kicks, particle budget
│   │   ├── pool.rs       # orchestration, two-way coupling, splash events
│   │   ├── config.rs     # Water/Fluid/Splash/PoolConfig, presets, stability bound
│   │   ├── rng.rs        # SplitMix64
│   │   └── math.rs       # Vec2, equal substeps
│   └── app/
│       ├── main.rs       # window, fixed-step loop, input, presets, props
│       └── render.rs     # view fit, water mesh + foam, bodies, spray, debug, HUD
└── tests/
    ├── water.rs          # energy, momentum, wave speed, symmetry, walls, stability
    ├── buoyancy.rs       # Archimedes, capsizing, sinking, exact wet area, walls
    ├── pool.rs           # splashes, coupling, wave riding, determinism, stress
    └── common/mod.rs
```

## Possible extensions

- **Volume conservation:** redistribute the height a body displaces so the waterline rises as the pool fills, and falls again when a crate is lifted out.
- **Body–body collisions:** SAT for boxes plus the same sequential-impulse solver, so crates can stack and jostle on the waves.
- **Wind and ambient swell:** drive the surface with a few low-frequency sine forcings or seeded noise, so the sea moves on its own.
- **GPU surface:** compute the springs in a fragment shader over a 1D texture, and render refraction plus a caustic pattern on the floor from the surface slope.
- **Player interaction:** a character controller that wades, swims below the surface, and leaves a wake by calling `disturb` along its path.
- **Implicit integrator:** a tridiagonal (Thomas algorithm) solve, so the step can be any length, compared with substepping in a benchmark.
