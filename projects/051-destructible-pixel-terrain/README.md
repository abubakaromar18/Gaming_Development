# 051 — Destructible Pixel Terrain

> Worms-style terrain stored as a packed bitmask: craters carved 64 pixels per instruction, circle-vs-pixel collision, ground that collapses when you blow its support away, and debris that falls like sand and becomes ground again.

**Stack:** C++ + raylib · **Level:** Advanced · **Track:** Graphics & Animation

## What it is

A destructible-terrain sandbox in the style of Worms and Liero. A seeded generator builds an island with hills, caves and a bedrock floor. Five worms stand on it. You walk, jump and aim one of them, then fire a wind-blown bazooka, a bouncing timed grenade or a hitscan shotgun. Clicking blasts the ground directly, and right-dragging paints new dirt, which falls as sand if it has nothing to rest on.

Everything that matters is in a framework-free C++20 core:

- **`TerrainMask`** holds one bit per pixel, 64 to a `uint64_t`, plus a second mask for indestructible bedrock. It tracks which 64×64 chunks changed.
- **`IslandFinder`** finds ground an explosion cut loose, with a bounded flood fill.
- **`DebrisSystem`** is a fixed-capacity falling-sand pool. Grains fly, land, slide and settle back into the mask.
- **`Collision` / `Physics`** provide circle-vs-bitmask overlap, surface normals, grid raycasts, sub-stepped ballistics and a Worms-style walker that climbs ledges.
- **`World`** ties it together: weapons as data, explosions with damage falloff and knock-back, fall damage, drowning and events.
- **`Painter`** colours the mask procedurally (grass, dirt, cave ceilings, stone), so no textures are needed.

```
  [1-3] Bazooka   seed 3   120 fps                 ▕████████▏  WIND →
  terrain 82118 px   debris 237   chunks uploaded 3
                                     ░░                    ☻▔
              ☻                    ░░░░  (painted dirt         ,,,,,,,,,
     ,,,,,,,,████,,,,       ✺      falling as sand)   ,,,,,,████████████,,
  ,,,████████████████,,,  (crater)   ☻ ╲aim     ,,,,,███████▓▓▓▓▓▓█████████
 ████████▓▓▓▓▓▓████████▀▀▀▀    ▀▀▀▀████     ,,,████████     ▓▓ cave ▓▓  ████
 ███  ▓▓ cave ▓▓  ███████████, debris ,████████████████▄▄▄▄▄▄▄▄▄▄▄▄▄▄██████
 ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ bedrock
 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ sea ~~~~~
```

## Gaming technique

Pixel terrain stores the level as an image instead of as geometry. "Is there ground at (x, y)?" is one array lookup, and destroying ground just clears pixels. Nothing like a collision mesh has to be rebuilt, because collision queries read the pixels directly. That's why it's the classic way to do fully destructible 2D worlds: Worms (1995 onward), Liero, Scorched Earth, Lemmings, and Noita, which takes it further by simulating every pixel.

| Piece | How it works | Code |
|---|---|---|
| **Bitmask storage** | 1 bit per pixel, packed 64 per word and row-major. A 2048×1024 map is 256 KiB instead of 2 MiB as bytes or 8 MiB as RGBA, so it stays in cache. | `TerrainMask` |
| **Crater carving** | For each row, the circle's span `[x0, x1)` is found with one square root and then nudged to agree exactly with the per-pixel rule (pixel centre within r). Each word in the span is cleared with `word &= ~(mask & ~bedrock)` and counted with `popcount`. That's up to 64 pixels per AND. | `forEachCircleSpan`, `carveSpan` |
| **Bedrock** | A second bitmask ANDed out of every clear. Indestructible pixels cost no branch per pixel. | `fixed_` |
| **Circle collision** | Bodies are circles. "How much ground is under me?" means summing `popcount(row & spanMask)` over the circle's rows: a few dozen instructions. `circleOverlaps` exits at the first non-empty row. | `Collision.cpp` |
| **Surface normal** | The sum of vectors from every solid pixel near the body towards its centre, normalised. Flat ground gives straight up, walls give sideways, and craters give smooth normals around the curve. No polygonisation needed. | `surfaceNormal` |
| **Anti-tunnelling** | Ballistic motion is split into sub-steps of at most ½ px (and ¼ radius), so a rocket at 20,000 px/s still stops at a 1-px wall. Raycasts use Amanatides–Woo grid traversal, which visits every cell the ray crosses. | `stepBallistic`, `raycast` |
| **Worm walking** | Move one pixel at a time. If blocked, try again up to 4 px higher (climbing a ledge). After moving, snap down up to 4 px to follow slopes, or fall if the ground is gone. | `stepWalking` |
| **Collapsing ground** | After a blast, flood-fill (4-connected) from every solid pixel around the crater. A component that reaches bedrock or the bottom row is anchored. One that can't is an island: it's removed from the mask and respawned as debris grains. | `IslandFinder` |
| **Falling sand** | Grains move one cell at a time (no skipping through walls). When blocked they lose their speed, then fall straight down, slide diagonally down, or settle. They only settle on a pixel directly below, so settled sand is always supported. | `DebrisSystem` |
| **Dirty chunks** | Every edit marks the 64×64 chunks it touched, widened by the painter's 4-px shading reach. Each frame the renderer recolours just those chunks and patches the GPU texture with `UpdateTextureRec`. | `takeDirtyRegions`, `TerrainRenderer` |
| **Explosion response** | Damage and knock-back fall off linearly to zero at 1.6× the crater radius, measured to the worm's edge, with extra lift so blasts throw worms in arcs. | `World::explode` |

## Software engineering concepts

- **Data-oriented representation.** The central decision is the data layout. Packing bits by row turns the three hot operations (carve, overlap and count) into word-wide bit operations. The benchmark below measures the payoff, and every other module is written against that layout.
- **Exactness by construction, verified against a reference.** The fast span rasteriser corrects its own ends with the per-pixel predicate, so it can't drift from the definition through float rounding. An early version produced spans that differed from the predicate on rare edge pixels (over 36 million carved pixels), and the benchmark's cross-check caught it. Tests compare carve, count and overlap with brute-force references over hundreds of random circles.
- **Bounded work per event.** A blast must not cost time proportional to the map. The island search only seeds from the crater's neighbourhood, stops each fill when it reaches an anchor, and gives up (assumes anchored) past `islandSearchLimit` pixels. Fills share a stamp buffer that is never cleared: each fill gets a new stamp, and a fill that reaches an earlier fill's stamp knows that region is anchored.
- **Invariants that hold across modules.** "Nothing solid floats" is kept by three separate rules: generation removes islands, blasts and paint collapse new ones, and debris only settles onto support. The stress test checks the whole chain with 375 random blasts and 60 paint strokes on each of three seeds, verified by an unbounded global search. Mass conservation is also tested: a collapsing island lands with exactly as many pixels as it had.
- **Pure core, thin platform.** `src/core` has no raylib, clock or I/O. `dt` is a parameter, randomness is a seeded SplitMix64, and a whole session reduces to `World::hash()`. Determinism tests replay 900 ticks of input, blasts and wind and compare hashes. The demo's `--frames` mode prints the same hash every run.
- **Events instead of callbacks.** The core reports explosions, collapses, damage, deaths and shots as plain `Event` values in a queue. The demo turns them into flashes, tracers, damage numbers and a log without the core knowing a renderer exists.
- **Configuration as data, validated at the boundary.** Weapons are `WeaponSpec` rows (blast radius, fuse, restitution, wind, hitscan, charge). `WorldConfig::validate()` and `GenParams::validate()` reject bad values with a message naming the field before a world exists.
- **RAII for GPU resources.** The demo's `Window` guard is declared before the renderer, so the terrain texture is released while the GL context still exists.
- **Trade-offs:**
  - Bitmask vs. polygon terrain: pixels make destruction trivial and exact but cost memory proportional to area, and give stair-stepped edges. Marching-squares contours from the mask would give smooth outlines and Box2D-style rigid bodies, at the cost of rebuilding geometry after every blast.
  - Islands become sand, not rigid chunks. A falling slab crumbles into a heap instead of tumbling as one piece. Rigid chunks would need a sprite per island and rotation-aware collision.
  - 4-connectivity means a bridge held by one diagonal pixel falls, which reads as physically right. 8-connectivity keeps more ground standing but leaves "floating by a corner" artefacts.
  - The island search limit trades exactness for bounded cost. A floating piece larger than the limit (8,000 px by default) stays up until a later blast nearby checks it again. Setting the limit to the map area makes the search exact. The stress test does that, and the bounded/unbounded agreement test checks they match when the limit isn't hit.
  - Debris ignores bodies and other grains in flight, which is cheap and invisible at this scale. Grains landing on a worm are resolved by the worm climbing out.
  - Fixed 120 Hz steps with backlog dropping: physics is stable and reproducible, but a stall over 100 ms slows game time instead of catching up.

## Architecture

```mermaid
flowchart LR
  subgraph core["src/core (pure C++20)"]
    GEN[TerrainGen<br/>fBm hills · caves · bedrock] --> MASK[(TerrainMask<br/>1 bit/px + bedrock bits<br/>dirty 64×64 chunks)]
    W[World<br/>worms · weapons · events] -->|carve / fill| MASK
    W --> PHYS[Physics<br/>sub-stepped ballistics · walker]
    PHYS --> COL[Collision<br/>popcount overlap · normals · raycast]
    COL --> MASK
    W -->|after each blast| ISL[IslandFinder<br/>bounded flood fill]
    ISL -->|floating pixels| DEB[DebrisSystem<br/>falling sand pool]
    W --> DEB
    DEB -->|settle| MASK
    MASK --> PAINT[Painter<br/>grass · dirt · stone colours]
  end
  subgraph platform["src/platform (raylib)"]
    MAIN[main.cpp<br/>input · FixedStepper · effects · HUD] --> W
    MAIN --> TR[TerrainRenderer<br/>UpdateTextureRec per dirty chunk]
  end
  MASK -->|takeDirtyRegions| TR
  PAINT --> TR
```

## Build, run, and test

Requires CMake 3.20+ and a C++20 compiler (GCC 11+, Clang 14+, MSVC 19.30+). raylib 5.0 is needed only for the demo. Catch2 v3 is used if installed, otherwise fetched automatically.

```bash
# dependencies (Debian/Ubuntu); macOS: brew install raylib catch2
sudo apt install cmake g++
# raylib isn't packaged on Ubuntu: let CMake build it from source instead
sudo apt install libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev

cmake -S . -B build -DTERRAIN_FETCH_RAYLIB=ON   # omit the flag if raylib is installed
cmake --build build -j

./build/terrain_demo                            # play
./build/terrain_demo --seed 7                   # another island
./build/terrain_demo --frames 900 --screenshot shot.png   # scripted run, prints stats + hash

ctest --test-dir build --output-on-failure      # 46 tests (Catch2)
./build/terrain_benchmark                       # pass a scale (e.g. 5) for longer runs
```

If raylib isn't available, CMake prints a warning and still builds the core library, tests and benchmark. `-DTERRAIN_BUILD_DEMO=OFF` skips the demo explicitly.

**Demo controls:** `A`/`D` or `←`/`→` walk · `W`/`S` or `↑`/`↓` aim · `Space` fire (hold to charge the bazooka and grenade) · `Enter` jump · `1`–`3` weapon · left click: blast · right drag: paint dirt · `N` new wind · `R` new island · `F1` dirty-chunk overlay · `Esc` quit.

All 46 tests passed here, with no warnings under `-Wall -Wextra -Wpedantic -Wconversion -Wshadow`. They also pass under AddressSanitizer and UBSan. raylib 5.0 was built from source, and the demo was run headlessly under Xvfb: 900 scripted frames with all three weapons, blasts and paint strokes. The final hash was identical across runs.

### Benchmark

One run on this machine (2 vCPU cloud container, GCC 13, `-O3`). Absolute numbers will differ on yours; the ratios are the point.

```
carve r=24 on 2048x1024, 20000 craters
  word spans :     1.36 us/crater    1065.0 Mpx/s
  per pixel  :    11.28 us/crater     128.3 Mpx/s   (8.3x slower, same removed pixels)
circle queries r=6, 500000 queries
  count (popcount) :  221.8 ns/query
  count (per pixel):  361.6 ns/query   (1.6x slower, results match)
  overlaps (early) :  146.6 ns/query
raycast, 200000 rays (avg 817 px each)
  grid traversal : 2721.1 ns/ray, 300 Mcells/s
island search after each of 400 blasts on 2048x1024 (35 islands dropped)
  bounded (limit 8000):    108.9 us/blast, 7632 px visited/blast
  whole map           :  12740.9 us/search
full world 640x360, explosion every 8 ticks, 6000 ticks @120 Hz
  simulate :  0.023 ms/tick avg,  0.587 ms worst, peak 6877 debris grains
  repaint  :  0.052 ms/tick, 2.46 dirty chunks/tick (of 60)
```

The bounded island search is about 117× cheaper than scanning the whole map after every blast. Dirty chunks mean a frame recolours about 4% of the map instead of all of it.

## Project structure

```
051-destructible-pixel-terrain/
├── CMakeLists.txt
├── src/
│   ├── core/                       # no raylib, no clock, no I/O
│   │   ├── Math.hpp                # Vec2, IRect, exact circle row spans
│   │   ├── Rng.hpp                 # SplitMix64 + per-cell hash
│   │   ├── TerrainMask.{hpp,cpp}   # packed bitmask, bedrock, span ops, dirty chunks
│   │   ├── TerrainGen.{hpp,cpp}    # fBm hills, random-walk caves, bedrock
│   │   ├── Islands.{hpp,cpp}       # bounded 4-connected flood fill
│   │   ├── Collision.{hpp,cpp}     # overlap, count, surface normal, raycast, ray-circle
│   │   ├── Physics.{hpp,cpp}       # sub-stepped ballistics, walker, lift-out
│   │   ├── Debris.{hpp,cpp}        # falling-sand grain pool
│   │   ├── Painter.{hpp,cpp}       # procedural colouring
│   │   ├── FixedStep.hpp           # fixed-timestep accumulator
│   │   ├── WorldConfig.{hpp,cpp}   # tunables + weapon table, validation
│   │   └── World.{hpp,cpp}         # worms, weapons, explosions, events, hash
│   └── platform/
│       ├── TerrainRenderer.{hpp,cpp}  # texture + per-chunk UpdateTextureRec, debug overlay
│       └── main.cpp                   # window, input, effects, HUD, scripted mode
├── bench/
│   └── terrain_benchmark.cpp       # word ops vs per-pixel, islands, raycasts, full world
└── tests/
    ├── TestHelpers.hpp
    ├── test_terrain_mask.cpp       # spans, exact circles vs brute force, bedrock, dirty chunks
    ├── test_generation_islands.cpp # determinism, anchoring, bridges, bounded == full
    ├── test_collision_physics.cpp  # overlap/normal/raycast, tunnelling, walking
    ├── test_debris_painter.cpp     # settling, heaps, mass conservation, colours
    ├── test_world.cpp              # weapons, wind, damage, drowning, determinism
    └── test_stress.cpp             # 375 random blasts per seed, global invariants
```

## Possible extensions

- **Rigid falling chunks:** turn islands into sprites with Box2D-style bodies, built from marching-squares outlines, and stamp them back into the mask where they come to rest.
- **Materials:** a few bits per pixel (sand, rock, metal) with different blast resistance, colours and debris behaviour, keeping the solid bitmask as a fast "any material" layer.
- **Smooth edges:** a marching-squares contour of the mask for anti-aliased rendering and sub-pixel normals.
- **Turn-based match:** teams, a turn timer, a camera that follows the projectile, and a CPU opponent that searches angle and power with the same deterministic simulation.
- **Larger worlds:** sparse chunk storage that skips all-air and all-solid chunks, plus multithreaded island searches for simultaneous blasts.
- **Networked replays:** the world is already deterministic, so sending inputs instead of state gives lockstep multiplayer and replay files.
