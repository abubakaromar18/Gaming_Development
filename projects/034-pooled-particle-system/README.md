# 034 — Pooled Particle System

> A data-driven 2D particle engine: emitters with continuous rates and burst schedules, over-lifetime size and color curves, and a structure-of-arrays pool that never allocates during play.

**Stack:** C++20 + raylib · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A reusable particle core plus a raylib playground. Six built-in effects ship as plain data: **explosion**, **sparks**, **smoke puff**, **confetti**, **fountain**, and **fire**. Click to play the selected one, hold the right mouse button to drag a fire trail around, and watch the overlay show the pool filling up, its high-water mark, and how many particles it had to refuse.

```
 268 FPS   x1.00
 [███████████████|                ]   pool 9412 / 20000   high 11873
 dropped 0   emitters 7
                                           .  *  .
                       ·°·.               * \|/ *        ▪ ▫  ▪
       :  ·  :       ·°  ° .°            -- ✸ --       ▫   ▪   ▫
        : · :          °·.°               * /|\ *        ▪  ▫
         :|:                                .  *  .      ▫     ▪
          |                                                       )(
          |                                                      (  )
 1 explosion  2 sparks  3 smoke puff  4 confetti  5 fountain  6 fire
```

Controls: **LMB** play the selected preset at the cursor, **RMB** (hold) moving fire trail, **1–6** pick a preset, **Space** pause, **T** toggle 0.25× slow motion, **C** clear, **F1** toggle the overlay, **Esc** quit. Options: `--seed N` and `--capacity N` (default 20,000).

The only texture is a soft radial dot generated at startup with `GenImageGradientRadial`. Confetti is drawn as rotated rectangles. There are no image files.

## Gaming technique: emitter-based particles

Almost every visual effect in a game is a particle system: explosions, muzzle flashes, dust, rain, magic, blood, confetti. A designer doesn't animate each spark by hand. They describe an **emitter**, and thousands of cheap, short-lived particles follow that description. This project implements the same pieces you find in Unity's Shuriken, Unreal's Cascade/Niagara, and Godot's `GPUParticles2D`:

| Piece | In this code | What it does |
|-------|--------------|--------------|
| **Effect definition** | `EmitterConfig` | Timeline (duration, looping), emission, spawn shape, initial ranges, forces, curves, blend hint |
| **Continuous emission** | `rate` | Particles per second. The fractional remainder carries over between frames, so 37.5/s really gives 37.5/s at any frame rate |
| **Bursts** | `Burst{time, min, max, cycles, interval}` | "At 0.1 s emit 35–45 particles, three times, 0.22 s apart." Re-armed on every loop |
| **Spawn shapes** | `SpawnShape` point / circle / box | Circle sampling uses `r = R·√u` so the disc is uniform by area instead of clumping in the middle |
| **Direction** | `Cone` (angle ± spread/2) or `Radial` | Radial pushes particles out from the emitter: the natural shape of an explosion |
| **Forces** | `gravity`, `drag` | Semi-implicit Euler with exponential drag `v *= e^(−k·dt)` |
| **Over-lifetime curves** | `sizeOverLife`, `colorOverLife` | Size and RGBA as functions of normalized age `t = age / lifetime` |
| **Random start tint** | `startTint` | Picks a random point on a gradient per particle (confetti colors) |

### The details that separate a good particle system from a naive one

**Sub-step emission timing.** A naive emitter spawns `rate × dt` particles at the emitter's current position at the start of the frame. At 30 FPS that gives visible clumps, one per frame, and a fast-moving emitter leaves a dotted line instead of a trail. Here, `EmitterState::advance` reports *when inside the step* each particle was born (`offset ∈ [0, dt)`). The system then:

1. **Interpolates the emitter's position** between last step and this step at that moment, so a trail dragged across the screen in one frame is still evenly spaced (tested: 8 particles 12.5 px apart over a 100 px sweep).
2. **Pre-ages the particle** by `dt − offset` and integrates it forward that far, so particles born early in the step are already a little further along than those born late.

Together these make the simulation **frame-rate independent**. A test runs the fountain at 30 Hz and 240 Hz and checks that the live count and the stream's mean height agree.

**Loop-safe burst scheduling.** A looping emitter splits each step at cycle boundaries and re-arms its bursts, so even a 1-second step over a 0.25-second loop fires all four bursts at their exact times.

**Curve baking.** Searching keyframes for every particle every frame is wasted work, because the curve never changes. At registration, each curve and gradient is sampled into a 64-entry lookup table (`BakedTrack`). Evaluation becomes one multiply, one index, and one lerp. The benchmark below measures what this buys.

**Overflow is a policy.** When the pool is full, new particles are dropped and counted. For cosmetic effects that's usually invisible, because the screen is already full of particles. The overlay shows the drop count and high-water mark so you can size the pool from playtest data.

## Software engineering concepts

- **Structure of arrays (SoA).** `ParticlePool` stores each attribute (`x`, `y`, `vx`, `vy`, `age`, …) in its own contiguous array instead of an array of `Particle` structs. The integrator reads only the columns it needs, so every byte in a cache line is useful, and the loops are simple for the compiler to vectorize. Project 011 pooled bullets as an array of structs. This project takes up the SoA layout that 011 listed as an extension.
- **Swap-and-pop dense packing.** Live particles always occupy `[0, size)`. Killing one copies the last particle into the hole, so there's no "alive" flag to test and no gaps to skip. A model-based test runs 20,000 random spawns and kills against a `std::map` reference and checks that the columns stay aligned.
- **Zero-allocation invariant, enforced by a test.** `tests/test_no_allocations.cpp` replaces global `operator new` with a counter, then runs a busy minute of bursts, looping emitters, a moving emitter, a `clear()`, and a saturated pool. It asserts that **0** allocations happened. All storage, including the emitter free list, is sized up front.
- **Flyweight definitions vs. per-instance state.** `EmitterConfig` (shared, immutable, validated once) is separate from `EmitterState` (a few doubles and burst counters per playing instance). Particles store a 16-bit `StyleId`, not a pointer to their config.
- **Generational handles.** `play()` returns an `EmitterHandle{index, generation}`. Emitter slots are recycled through a LIFO free list, and the generation makes a handle to a finished emitter go stale, so `moveTo(oldHandle)` can't steer the effect that reused its slot.
- **Strong types.** `StyleId` is an `enum class`, so it can't be mixed up with a particle index or a slot index.
- **Generic, allocation-free callbacks.** `EmitterState::advance` takes the spawn callback as a template parameter instead of a `std::function`, which keeps the emission clock independent of what a particle is with no heap or virtual call.
- **Functional core, imperative shell.** `src/core` has no raylib, clock, or I/O. `ParticleSystem::update(dt, rng)` receives time and randomness, and the RNG is drawn in a fixed order per spawn whether or not the particle fits, so pool occupancy never shifts the random stream. Same seed plus same dt sequence produces the same `stateHash()`.
- **Fail fast on configuration.** `EmitterConfig::validate()` rejects inverted ranges, non-positive lifetimes, bursts scheduled past the duration, and effects that emit nothing, naming the effect and field. `addStyle` validates before registering, so the hot loop trusts its data.
- **Per-style precomputation.** `exp(−drag·dt)` is computed once per style per step, not once per particle.

**Trade-offs**

- **Drop-new overflow.** Cheapest and deterministic, but a big explosion while the pool is full simply doesn't appear. Alternatives are recycling the oldest particle (needs a ring buffer or an O(n) search) or per-effect budgets.
- **SoA ergonomics.** Spawning writes 13 separate arrays, and `kill` touches all of them. AoS is friendlier to read and better when you always touch every field. SoA wins when hot loops touch a few fields of many particles, which is exactly the integrator's job.
- **Swap-and-pop changes order.** Draw order shifts as particles die. That's fine for additive glow and mostly unnoticeable for soft smoke, but a system that sorts particles for correct alpha blending would sort indices each frame.
- **Baked curves are approximate.** A sharp keyframe corner can be cut by up to half a sample interval. Tests bound the error, and endpoints are exact. Sixty-four samples per curve is 256 B for size and 1 KiB for color per style.
- **Rendering hints in core data.** `BlendMode` and `ParticleShape` live in `EmitterConfig` as plain enums, so an effect is one self-contained definition. The cost is that the core knows the *names* of render concepts, although nothing in the core uses them.
- **CPU, not GPU.** Engines simulate millions of particles in compute shaders. The CPU approach here is simpler, deterministic, testable, and fast enough for hundreds of thousands. Collisions with game state and gameplay-relevant particles are also easier on the CPU.

### Benchmark

`particle_benchmark` keeps the pool near capacity with eight fountains and times `update()` (integrate, kill, emit, evaluate curves). It then compares keyframe evaluation with baked lookup on random `t` values. The build was Release and ran in this project's cloud sandbox, so absolute numbers will vary by machine:

```
600 frames at 60 Hz per configuration
capacity    1000  avg live      996     0.008 ms/frame    8.22 ns/particle
capacity   10000  avg live     9991     0.079 ms/frame    7.92 ns/particle
capacity  100000  avg live    99979     0.992 ms/frame    9.92 ns/particle
capacity  500000  avg live   499970     5.469 ms/frame   10.94 ns/particle
curve (8 keys)    exact   2.22 ns/eval   baked   1.57 ns/eval   x1.41
gradient (4 keys) exact   5.18 ns/eval   baked   3.13 ns/eval   x1.65
```

Cost per particle stays roughly flat from 1,000 to 500,000 particles. It rises a little once the working set (about 74 B × capacity) falls out of cache. Baking pays off most for gradients, which interpolate four channels. Its other benefit is that the cost no longer depends on how many keys a designer adds.

The raylib renderer, not the simulation, is the limit in the demo. Each particle is a separate textured quad in raylib's batcher.

## Architecture

```mermaid
flowchart LR
  subgraph Shell["src/platform (raylib)"]
    Input[Mouse / keys] --> Main["main.cpp<br/>clamped variable dt"]
    Renderer["Renderer<br/>alpha pass, additive pass, HUD"]
  end
  subgraph Core["src/core (pure C++20)"]
    Presets["Presets<br/>(EmitterConfig data)"] --> Add["addStyle()<br/>validate + bake curves"]
    Add --> Styles[(Styles:<br/>config + BakedTrack)]
    Sys["ParticleSystem::update(dt, rng)"]
    Slots["Emitter slots<br/>EmitterState + handle generation"]
    Pool[("ParticlePool (SoA)<br/>x | y | vx | vy | age | ... | color")]
    Rng[(Seeded Rng)]
    Sys -->|1. integrate + kill| Pool
    Sys -->|2. advance clocks| Slots
    Slots -->|"spawn(offset)<br/>lerp position, pre-age"| Pool
    Sys -->|3. size/color from curves| Pool
    Styles -.-> Sys
    Rng -.-> Sys
  end
  Main -->|play / moveTo / stop| Sys
  Pool -->|const columns| Renderer
```

## Build, run, and test

Requires CMake 3.20+ and a C++20 compiler (GCC 11+, Clang 14+, MSVC 19.30+). raylib 5.0 is needed only for the demo. Catch2 v3 is found locally or fetched automatically.

```bash
# dependencies (Debian/Ubuntu); macOS: brew install raylib catch2
sudo apt install cmake g++
# raylib isn't packaged on Ubuntu: let CMake build it from source instead
sudo apt install libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev

cmake -S . -B build -DPARTICLES_FETCH_RAYLIB=ON   # omit the flag if raylib is installed
cmake --build build -j

./build/particle_demo                             # play
./build/particle_demo --seed 7 --capacity 50000

ctest --test-dir build --output-on-failure        # 39 tests (Catch2)
./build/particle_benchmark 600                    # frames per configuration
```

If raylib isn't available, CMake prints a warning and still builds the core library, tests, and benchmark. `-DPARTICLES_BUILD_DEMO=OFF` skips the demo explicitly.

The tests and benchmark were built and run here, and the build had no warnings under `-Wall -Wextra -Wpedantic -Wconversion -Wshadow`. raylib 5.0 was built from source, and the demo was run headlessly under Xvfb to confirm that the window, generated texture, ambient emitters, and overlay render.

## Project structure

```
034-pooled-particle-system/
├── CMakeLists.txt
├── src/
│   ├── core/                      # no raylib, no clock, no I/O
│   │   ├── ParticlePool.hpp/.cpp  # SoA columns, swap-and-pop, drop counting
│   │   ├── ParticleSystem.hpp/.cpp# styles, emitter slots + handles, update pipeline
│   │   ├── Emitter.hpp            # emission clock: rate carry, bursts, loops, sub-step offsets
│   │   ├── EmitterConfig.hpp/.cpp # effect definition, spawn shapes, validation
│   │   ├── Curve.hpp              # keyframe curves/gradients + baked lookup tables
│   │   ├── Presets.hpp/.cpp       # explosion, sparks, smoke, confetti, fountain, fire
│   │   ├── Math.hpp               # Vec2, Color4, lerp
│   │   └── Rng.hpp                # SplitMix64
│   └── platform/
│       ├── main.cpp               # window, input, CLI options
│       └── Renderer.hpp/.cpp      # generated dot texture, blend passes, HUD
├── tests/
│   ├── test_particle_pool.cpp     # packing, drops, high water, model-based stress
│   ├── test_emitter.cpp           # frame-rate-independent counts, bursts, loops
│   ├── test_particle_system.cpp   # physics, curves, trails, determinism, handles
│   ├── test_curve.cpp             # interpolation, validation, baking error
│   ├── test_emitter_config.cpp    # validation rules, shape sampling
│   └── test_no_allocations.cpp    # counts operator new during a busy minute
└── bench/
    └── particle_benchmark.cpp
```

## Possible extensions

- **Sub-emitters.** Spawn a child effect when a particle dies (fireworks that burst into sparks), using a fixed-size event queue so the zero-allocation guarantee holds.
- **Collision.** Bounce particles off a ground line or tile map with restitution, and let sparks die on impact.
- **Data files.** Load `EmitterConfig` from JSON or TOML with hot reload, reusing `validate()` for error messages.
- **SIMD integrator.** Hand-vectorize the `x/vx` loop with SSE/NEON (or `std::experimental::simd`) and compare it with the auto-vectorized version.
- **Instanced rendering.** Upload the SoA columns to a GPU buffer and draw every particle with a single instanced draw call.
- **Recycle-oldest overflow.** Add an `OverflowPolicy` and benchmark it against drop-new under sustained saturation.
- **Soft depth sorting.** Sort alpha-blended smoke back-to-front by spawn time, and measure what it costs.
