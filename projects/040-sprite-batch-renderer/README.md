# 040 — Sprite Batch Renderer

> A batched quad renderer that turns thousands of independently submitted sprites into a handful of draw calls, using one packed 64-bit sort key, a pass-skipping radix sort, texture atlasing and a shared quad index buffer.

**Stack:** C++ + SDL2 · **Level:** Advanced · **Track:** Graphics & Animation

## What it is

A reusable `SpriteBatcher` plus an SDL2 stress demo. Gameplay code calls `submit(sprite)` in whatever order is convenient. At `end()` the batcher culls, sorts and writes every visible quad into one vertex buffer, then cuts that buffer into the fewest draw calls the requested ordering allows.

The demo scene has 3,000 rotating, tinted shapes plus 750 additive glows over a tiled floor, spread over three layers and three blend modes. You can switch sort modes, separate textures vs. one atlas, culling, and radix vs. `std::stable_sort` while it runs. The window title shows the draw-call count and *why* each extra call happened:

```
sort=back-to-front textures=atlas cull=on algo=radix | sprites=4125 drawn=2772 culled=1353 |
draw calls=3 (breaks tex=0 blend=2 cap=0) | build 0.24 ms
```

```
 ┌───────────────────────────────────────────────┐
 │ ░░▒▒░░▒▒░░  layer 0: opaque checkerboard tiles │  1 draw call
 │  ◆ ● ★ ○ ■  layer 1: alpha shapes, by depth    │  1 draw call (atlas) / ~1600 (separate)
 │   (✺)  (✺)  layer 2: additive glows            │  1 draw call
 └───────────────────────────────────────────────┘
```

## Gaming technique

Every draw call costs CPU time in the driver: validating state, binding the texture and blend pipeline, and recording a command for the GPU. A 2D game that issues one call per sprite runs into that cost after a few thousand sprites, even though the GPU itself is mostly idle. **Sprite batching** puts many quads into one vertex buffer and draws them with a single call. That only works while GPU state stays the same, so the real work is **ordering** sprites to keep state changes rare.

The pieces, and where they live in this code:

1. **Transform on the CPU** (`SpriteBatcher::submit`). Each sprite's pivot, size, rotation and the camera's pan and zoom are baked into four screen-space vertices. Unrotated sprites skip the trig entirely. SDL_Renderer has no view matrix, so this is required here. A GPU renderer would keep vertices in world space and upload the camera as a uniform.
2. **Culling before sorting.** The rotated corners' bounding box is tested against the camera's world rectangle. An off-screen sprite costs one transform and one box test. It never takes a sort slot, a vertex write or upload bandwidth.
3. **One packed sort key** (`SortKey.hpp`). Layer, depth, blend and texture are packed most-significant-first into a `uint64_t`, so a single integer comparison orders a sprite by every criterion at once. This is the same idea as the "draw call bucketing" keys described for console engines.
   ```
   63    56 55          32 31   18 17 16 15       0
   [ layer ][ depth (24b) ][unused][blend][ texture ]
   ```
4. **Sort modes**, the same set XNA/MonoGame's `SpriteSortMode` offers:
   - *Submission* keeps your order.
   - *Texture* groups by blend, then texture, for the fewest draw calls. The order inside a layer is not kept.
   - *Back-to-front* is required for overlapping translucency.
   - *Front-to-back* lets a depth-tested GPU reject hidden opaque pixels.
   Layers always win, so "UI above world" holds in every mode.
5. **Stable LSD radix sort** (`RadixSort.cpp`). Eight byte-wide passes, and any pass whose byte is the same in every key is skipped. A frame that only uses layer and texture bits does 2–3 passes. Because the sort is stable, equal keys keep submission order, so the key needs no sequence number.
6. **Texture atlas** (`ProceduralArt.cpp`, `ArtLibrary`). Five shapes in five textures means that, when sorted by depth, almost every neighbouring pair of sprites is a texture break. Put the same art into one atlas and a shape change becomes just a different UV rectangle, so depth order and batching stop competing. Transparent padding around each cell stops bilinear filtering from bleeding neighbours into edges.
7. **Shared static index buffer.** Every quad uses the same six indices (0-1-2, 2-3-0), offset by 4 per quad. Each batch starts at its own `firstVertex`, so every batch reuses one index buffer that is built once. No index data is generated per frame.
8. **Capacity splits.** By default a batch holds at most 16,384 quads (65,536 vertices, the 16-bit index limit). Larger runs split cleanly.

Shipped engines do the same: MonoGame/XNA `SpriteBatch`, LibGDX `SpriteBatch`, Unity's 2D dynamic batching and sprite atlases, Godot's 2D canvas batching, and Unreal's Paper2D/Slate element batching all build a sort key, sort, and merge runs that share state.

### Benchmarks (from `sprite_bench`, Release, this container)

The benchmark times the CPU side of a frame (transform, sort, vertex build) and counts the draw calls each strategy produces for the demo scene, with culling off and the whole world in view:

| movers (total sprites) | sort / textures | draw calls | radix passes | radix ms | `std::stable_sort` ms |
|---|---|---:|---:|---:|---:|
| 10k (12,875) | submission / separate | 8,054 | 1 | 0.43 | 0.42 |
| 10k (12,875) | texture / separate | **7** | 3 | 0.49 | 0.58 |
| 10k (12,875) | back-to-front / separate | 8,010 | 6 | 0.55 | 0.93 |
| 10k (12,875) | back-to-front / atlas | **3** | 5 | 0.51 | 0.92 |
| 100k (125,375) | texture / separate | 13 | 3 | 5.88 | 7.28 |
| 100k (125,375) | back-to-front / separate | 80,166 | 6 | 10.62 | 13.43 |
| 100k (125,375) | back-to-front / atlas | **10** | 5 | 6.69 | 13.03 |

How to read it:
- **Sorting by texture** cuts draw calls from about 8,000 to 7, but gives up depth order.
- **An atlas** gives you depth order *and* 3 draw calls: one per blend mode. At 100k, capacity splits add a few more.
- **Radix sort** is about 2× faster than `std::stable_sort` when the key has depth bits, and the same when the keys are almost sorted already. In that case `std::stable_sort`'s merge pass is close to linear.

## Software engineering concepts

- **Separation of simulation and presentation.** `src/core` has no SDL include. `SdlSpriteRenderer` is the only file that knows about SDL: it uploads `Image`s and replays a `FrameGeometry` as one `SDL_RenderGeometryRaw` call per batch. Swapping in OpenGL, Vulkan or a test double means writing a new renderer, not touching the batcher.
- **Data-oriented design.** `submit()` writes a compact `Command` (screen corners, UV, color, state) and a `uint64_t` key into two parallel arrays. The sort moves 4-byte indices, not 56-byte commands, and `end()` reads the commands once in sorted order.
- **Zero steady-state allocation.** Every buffer (commands, keys, radix scratch, vertices, batches) is cleared, never freed. A test checks that the vertex buffer's address stays the same across frames.
- **Interop by layout, not by copying.** `Vertex` has the same field order as `SDL_Vertex`. SDL reads position, color and UV through strided pointers straight out of the batcher's buffer. `static_assert`s check the color layout SDL depends on.
- **Observability as a feature.** `BatchStats` records *why* each batch broke (texture, blend or capacity), which tells you what to fix: add an atlas, regroup blend modes, or enlarge the buffer.
- **Explicit contracts and error handling.** `begin`/`submit`/`end` misuse throws `std::logic_error`. Invalid textures, non-finite geometry and bad configs throw `std::invalid_argument`. SDL failures become `std::runtime_error` carrying `SDL_GetError()`.
- **Injected time and randomness.** `DemoScene::update(dt)` and a seeded SplitMix64 make frames reproducible: the same seed and dt sequence give bit-identical vertex buffers, and a test checks this.
- **Testing against an independent model.** The 200k-sprite stress test rebuilds the expected batch list using `std::stable_sort` and its own run-splitting loop, then compares every batch in all four sort modes.

**Trade-offs**
- *CPU transform vs. GPU instancing.* Baking vertices on the CPU costs 4 vertices × 20 bytes per sprite, but it works on any backend, including SDL_Renderer. Instancing (one small instance record per sprite, expanded by a vertex shader) cuts bandwidth, but it needs a GPU API and shaders.
- *Texture mode breaks order.* It is only correct when sprites in a layer don't overlap, or when their blend is order-independent (opaque with a depth buffer, or additive). That is why it's opt-in per batcher and layers still apply.
- *24-bit depth.* Two sprites within 1/16.7M of each other tie and fall back to texture order. More depth bits would leave fewer bits for layers and textures.
- *Radix vs. comparison sort.* Radix needs O(n) scratch memory and only pays off for large n or keys with many active bytes. The pass-skipping keeps it from losing on small, simple keys.
- *An atlas has costs too:* a size limit (GPUs cap texture dimensions), padding waste, and mipmap bleeding. This project uses fixed grid cells. Project 032 covers proper rectangle packing.

## Architecture

```mermaid
flowchart LR
  subgraph core["src/core (pure C++20, no SDL)"]
    Scene[DemoScene<br/>update dt, seeded RNG] -->|submit Sprite| Batcher
    Art[ArtLibrary<br/>SDF shapes + atlas] -->|TextureId + UV| Scene
    Cam[Camera2D] --> Batcher
    subgraph Batcher[SpriteBatcher]
      direction TB
      T[transform + cull] --> K[pack 64-bit key]
      K --> R[RadixSorter<br/>stable, pass-skipping]
      R --> B[merge runs into Batches<br/>texture / blend / capacity breaks]
    end
  end
  B -->|FrameGeometry<br/>vertices + batches + stats| SDL
  Art -->|Images| SDL
  subgraph platform["src/platform (SDL2)"]
    SDL[SdlSpriteRenderer<br/>one SDL_RenderGeometryRaw per batch]
    Main[main.cpp<br/>input, camera, HUD title]
  end
  Main --> Scene
  Main --> SDL
```

## Build, run, and test

Requires CMake 3.20+, a C++20 compiler (GCC 11+, Clang 14+, MSVC 19.30+), and SDL2 ≥ 2.0.18 for the demo (it uses `SDL_RenderGeometryRaw`). Catch2 v3 is used if it's installed and fetched automatically if not.

```bash
# dependencies: Debian/Ubuntu (macOS: brew install sdl2 catch2)
sudo apt install cmake g++ libsdl2-dev catch2

cmake -S . -B build
cmake --build build -j

./build/sprite_batch_demo                               # interactive
./build/sprite_batch_demo --sprites 20000 --sort back-to-front --textures separate
./build/sprite_batch_demo --frames 300 --software       # scripted run, prints stats

./build/sprite_bench                                    # 1k / 10k / 100k table
./build/sprite_bench 250000

ctest --test-dir build --output-on-failure              # 40 tests (Catch2)
```

If SDL2 isn't found, CMake prints a warning and still builds the core, the benchmark and the tests. `-DSPRITEBATCH_BUILD_DEMO=OFF` skips the demo explicitly.

**Demo keys:** `1`–`4` sort mode (submission, texture, back-to-front, front-to-back) · `T` separate textures / atlas · `C` culling · `R` radix / `std::stable_sort` · `+`/`-` double or halve the sprite count · `WASD`/arrows pan · `Q`/`E` zoom · `Esc` quit.

All 40 tests passed and the benchmark ran here. The SDL2 demo was built and run headlessly under Xvfb in both accelerated and software modes. Examples: with about 2,800 sprites on screen, texture sort + atlas gave 3 draw calls, and submission order + separate textures gave 1,609.

## Project structure

```
040-sprite-batch-renderer/
├── CMakeLists.txt
├── bench/
│   └── sprite_bench.cpp          # draw calls + CPU time per strategy, radix vs std
├── src/
│   ├── core/                     # no SDL, no clock
│   │   ├── Math.hpp              # Vec2, Color, UvRect, Aabb
│   │   ├── Camera2D.{hpp,cpp}    # pan/zoom, world->screen, visible bounds
│   │   ├── Sprite.hpp            # Sprite, TextureId, BlendMode
│   │   ├── SortKey.{hpp,cpp}     # 64-bit key layout, sort modes, depth quantization
│   │   ├── RadixSort.{hpp,cpp}   # stable LSD radix sort with pass skipping
│   │   ├── SpriteBatcher.{hpp,cpp} # transform, cull, sort, batch, shared index buffer
│   │   ├── ProceduralArt.{hpp,cpp} # SDF shape rasterizer + grid atlas builder
│   │   ├── ArtLibrary.{hpp,cpp}  # same art as separate textures or one atlas
│   │   ├── DemoScene.{hpp,cpp}   # three-layer stress scene, dt + seeded RNG
│   │   └── Rng.hpp               # SplitMix64
│   └── platform/
│       ├── SdlSpriteRenderer.{hpp,cpp} # texture upload, one draw per batch
│       └── main.cpp              # window, input, camera, stats in the title bar
└── tests/
    ├── test_sort_key.cpp
    ├── test_radix_sort.cpp
    ├── test_sprite_batcher.cpp
    ├── test_procedural_art.cpp
    ├── test_demo_scene.cpp
    └── test_stress.cpp           # 200k sprites vs an independent model
```

## Possible extensions

- **GPU instancing backend** (OpenGL 3.3 or SDL3 GPU): upload one instance per sprite and expand quads in a vertex shader, then compare bandwidth with this CPU-vertex path.
- **Texture arrays / bindless**: sample several textures in one draw call, using an array index in the vertex, so texture breaks disappear without an atlas.
- **Multithreaded submission**: per-thread command buffers merged before the sort, or a parallel radix histogram.
- **Spatial-hash culling** for static tiles, so off-screen tiles aren't even submitted.
- **Persistent/static batches** for geometry that never moves (tilemaps), rebuilt only when it changes.
- **Real atlas packing** (MaxRects, from project 032) with trimmed sprites and per-region pivots.
