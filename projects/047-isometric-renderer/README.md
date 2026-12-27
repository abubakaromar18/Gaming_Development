# 047 — Isometric Renderer

> A procedurally generated isometric island with stepped terrain, buildings, trees and wandering units, drawn back to front with a topological depth sort, rotatable in quarter turns, and editable by clicking tiles picked with a ray march through the height grid.

**Stack:** Python + pygame · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A 40×40 heightmap (seeded value noise, quantized into 9 levels) is drawn as solid columns: water, sand, grass, rock and snow. On top stand flat-roofed buildings (including long 6×1 walls), trees, and a dozen units that hop between walkable neighbors. Everything is filled polygons computed from 3D boxes, with no image assets.

- **Hover** outlines the exact face under the cursor (top, left side or right side), even on cliffs.
- **Left click** raises the picked tile, or selects a unit. **Right click** lowers. Terrain types follow height, so lowering a beach floods it.
- **Q / E** rotate the view 90°. **N** switches to a naive `x + y` sort so you can watch it break: buildings get painted over by the ground in front of them, and units sink into tiles.

```
                      ◇
                   ◇  ▲  ◇              ▲ tree     ■ unit
                ◇  ◇ ┌──┐ ◇  ◇         ┌──┐ building
             ◇  ◇  ◇ │▒▒│ ◇  ◇  ◇
          ◇  ◇  ■  ◇ └──┘ ◇  ≈  ≈  ◇   ◇ grass   ≈ water
             ◇  ◇  ◇  ◇  ≈  ≈  ≈
                ◇  ◇  ◇  ≈  ≈        +x goes down-right, +y down-left,
                   ◇  ◇  ≈           +z straight up; camera at the +x+y+z corner
                      ◇
```

## Gaming technique

### Projection

The classic "isometric" look in pixel-art games (SimCity 2000, Age of Empires II, Diablo II, RollerCoaster Tycoon) is really a 2:1 *dimetric* projection. Tiles are diamonds twice as wide as they are tall, which keeps pixel edges clean:

```
sx = (x - y) · tile_w / 2
sy = (x + y) · tile_h / 2  -  z · level_h
```

`unproject` inverts it on any horizontal plane `z = h`, which is what the flat-ground picking shortcut uses, and what goes wrong once terrain has height.

### Depth sorting

There is no depth buffer, so items are painted back to front (painter's algorithm). The question is the order.

- **Naive:** sort by `x + y` of each item's center (or anchor tile). This is exact for things that fit inside one tile, which is why many tile games ban multi-tile sprites or slice them into 1-tile strips. It fails for a long wall: a unit tucked behind the far end of a 6×1 wall has a *larger* `x + y` than the wall's center, so it gets painted on top. `test_naive_key_gets_a_long_wall_wrong` pins this case down.
- **Topological (this project):** two items need an order only if their screen silhouettes overlap. If they do and the boxes don't interpenetrate, some axis-aligned plane separates them, and the box on the camera side (+x, +y or +z) is in front. Those pairwise facts form a DAG. Kahn's algorithm then emits a valid painter's order. Independent items are tie-broken by the naive key via a heap, so the output is deterministic. This is the approach described by Shaun Lebron's isometric sorting write-up and used, in some form, by many engines with free-form isometric objects.

The silhouette of a box is a hexagon whose edges are parallel to the three projected axes, so it is exactly the intersection of three slabs:

```
p = x - y            q = x·th - z·lh            r = y·th - z·lh
```

Overlap tests and point-in-silhouette tests are three interval checks, with no polygon clipping.

### Picking with elevation

A screen pixel corresponds to a *ray* through the world: `(x, y, z) + s·(1, 1, th/lh)` keeps the pixel fixed. `pick_tile` starts where that ray crosses the highest terrain level and marches it away from the camera one cell at a time (a 2D DDA, as in Amanatides & Woo voxel traversal). It stops at the first column whose top the ray dips below. Whether the ray entered that cell above the top or through the +x / +y boundary tells you the face: top, right or left. Cost is proportional to the ray length, not the map size.

`pick_drawn` is the generic alternative: scan the painted items in reverse and return the first silhouette containing the point. It works for any item kind, so it is used to select units. Tests check that the two pickers agree on random height fields.

### Rotation

Quarter-turn rotation is done by rotating *coordinates*, not the projection. The world stays in map space. Each frame the scene is built in view space, where the camera is always at the +x/+y corner, so the sorter, pickers and renderer never know a rotation happened.

## Software engineering concepts

- **Pure core, thin shell.** `core/` never imports pygame or reads a clock. `platform/` converts input into camera moves and edit calls, measures the frame time, and draws the sorted scene. 100 core tests run without a display.
- **One shape for everything.** Terrain columns, buildings, trees and units are all `Box3`. Sorting, culling and picking are written once against boxes. The renderer dispatches on `ItemKind` only to choose colors and decorations.
- **Oracle-based property tests.** The draw order isn't checked by hand-picked expectations. `helpers.ray_front` ray-casts every box to find the truly visible one at a pixel, and the tests compare it with what the painter's order shows at thousands of random pixels in 12 random scenes. The same oracle proves the naive sort fails on most of them. The DDA picker is checked the same way against a brute-force reverse scan.
- **Spatial hashing.** Candidate pairs come from a uniform grid over screen rectangles, so a 30×30 grid tests under 7% of all pairs. A test checks that the bucket size changes only the work done, never the resulting edges.
- **Graceful degradation.** Interpenetrating boxes have no correct order. They fall back to the naive key, and any cycle is broken by releasing the shallowest remaining item. `SortStats` counts both, and the HUD shows them.
- **Injected time and randomness.** `World.update(dt, rng)`, generation takes an `rng`, and the headless autopilot runs at a fixed 1/60 s, so a seed reproduces a whole session.
- **Validated configuration.** `WorldConfig` and `Projection` are frozen dataclasses that reject bad values at construction. Edits return an `EditResult` instead of raising for expected refusals (out of bounds, building in the way, height limit).

**Trade-offs**
- The topological sort costs far more than a key sort (see the benchmark). The scene is rebuilt every frame because units move. A production renderer would cache the static terrain and building order and insert only the moving items, or slice tall sprites into tile-width strips so a key sort is exact again.
- The separating-plane rule is exact only for non-intersecting convex boxes. Concave props (an L-shaped building) must be split into boxes.
- Units stand on the highest ground under their footprint, so they hop up a step slightly early instead of interpenetrating the neighbor column. That is a visual compromise that keeps the sort exact.
- Terrain picking ignores props by design, so you can edit the ground behind a building. Unit selection uses the generic reverse scan, which is O(n) per query but needs no extra data structure.
- Per-face shading is fixed to the screen, so the light appears to rotate with the camera. A world-space light would need face normals mapped through the orientation.

## Architecture

```mermaid
flowchart LR
  subgraph platform [platform/ - pygame]
    Input[keys / mouse / Clock] --> App[app.py]
    App --> Renderer[renderer.py]
  end
  subgraph core [core/ - pure Python]
    Config[(WorldConfig)] --> World
    Terrain[terrain.py: noise, TileMap] --> World[world.py: props, units, edits]
    World --> Scene[scene.py: map to view, cull]
    Orientation[orientation.py] --> Scene
    Projection[projection.py: hexagon slabs] --> Scene
    Scene --> Depth[depth.py: spatial hash + DAG + Kahn]
    Picking[picking.py: DDA ray march, reverse scan]
    Camera[camera.py: focus, zoom, pan]
  end
  App -->|dt, rng, edits| World
  App -->|pan / zoom| Camera
  App -->|cursor| Picking
  Depth -->|sorted DrawItems| Renderer
  Camera --> Renderer
```

## Build, run, and test

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

isorender                         # or: python -m isorender
isorender --seed 3 --map 56 --width 1600 --height 900

pytest                            # 102 tests; the core needs no display
python benchmarks/bench_depth.py  # sort cost vs. map size
```

Controls: **WASD / arrows** pan, **mouse wheel** zoom toward the cursor, **Q / E** rotate, **LMB** raise tile or select unit, **RMB** lower tile, **N** naive vs. topological sort, **G** grid lines, **Space** pause units, **R** new map, **Esc** quit. `isorender --frames 600` runs a scripted autopilot (rotations, sort toggles, edits) and exits. The smoke test uses it with SDL's dummy video driver.

Benchmark on the build machine (whole map, no culling, best of 5):

```
    map  items  pairs tested   all pairs   edges  naive ms  topo ms
  16x16    284          7913       40186    1678      0.07      4.8
  32x32   1103         34940      607753    5935      0.27     20.2
  64x64   4362        141625     9511341   21600      2.07    195.1
```

With viewport culling, a 1280×720 view holds 500 to 1,300 items, which sorts in about 10 to 35 ms in CPython.

## Project structure

```
src/isorender/
├── core/
│   ├── geometry.py     # Box3: the one shape everything is made of
│   ├── projection.py   # dimetric project/unproject, hexagon slabs, visible faces
│   ├── orientation.py  # quarter-turn map <-> view coordinate mapping
│   ├── config.py       # WorldConfig, validated
│   ├── terrain.py      # seeded value noise, TileMap, height -> terrain kind
│   ├── world.py        # buildings, trees, wandering units, raise/lower edits
│   ├── depth.py        # naive key sort, topological sort with spatial hash
│   ├── picking.py      # DDA ray-march tile picker, reverse-scan item picker
│   ├── scene.py        # map -> view boxes, culling, sorting, terrain picks
│   └── camera.py       # focus/zoom/pan in screen space
├── platform/
│   ├── renderer.py     # procedural polygons, shading, hover outlines, HUD
│   └── app.py          # main loop, input, CLI, headless autopilot
└── __main__.py
tests/                  # projection, orientation, terrain, world, depth, picking, scene, camera, smoke
benchmarks/bench_depth.py
```

## Possible extensions

- Cache the static sort and insert moving units incrementally, then compare frame times with the full rebuild
- Sloped tiles (half-level ramps and corner slopes, as in SimCity 2000 and OpenTTD), with picking on the sloped surfaces
- A* pathfinding for selected units, respecting the step-height rule
- Sprite slicing: split multi-tile buildings into tile-width strips so a plain key sort becomes exact, and benchmark the two approaches
- World-space lighting and baked ambient occlusion from neighboring column heights
- Chunked terrain meshes cached to surfaces, so large maps redraw only dirty chunks
