# 048 — Hex Grid Library

> Everything a hex-based game needs from its grid: cube math, distance, lines, rings, picking, offset storage, A*, and field of view, plus a Canvas explorer to watch it all work.

**Stack:** TypeScript · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A framework-free TypeScript hex grid library (`src/core`) and a small browser demo on top of it. The demo generates a seeded island and drops a unit near the middle. Hover any tile to run a query from the unit to that tile. Click to walk there; forests and hills slow the unit down.

| Key | Query | Library call |
|-----|-------|--------------|
| 1 | Straight line | `hexLine` |
| 2 | Ring through the hovered hex | `ring` |
| 3 | Every hex within that distance | `range` |
| 4 | Cheapest path, with its cost | `findPath` (A*) |
| 5 | Movement range for 6 points, each hex labelled with its cost | `reachable` (Dijkstra) |
| 6 | Field of view (forest and mountains block sight) | `fieldOfView` |

**F** flips between pointy-top and flat-top. **C** shows axial coordinates. **N** generates the next seed's map.

```
 pointy-top grid, axial (q, r); s = -q - r is implied

        (0,-1)  (1,-1)            q grows to the right
    (-1,0)  (0,0)   (1,0)         r grows down-right
        (-1,1)  (0,1)             every neighbour is exactly 1 step away
```

## Gaming technique

Square grids have two kinds of neighbour: four that share an edge and four that share only a corner. That makes movement rules awkward (is a diagonal step 1 or 1.41?). On a hex grid all six neighbours share an edge and sit the same distance away, so movement, range, and area effects look the same in every direction. That's why wargames, Civilization V and VI, Battle for Wesnoth, Heroes of Might and Magic, and countless tabletop adaptations use hexes.

The catch is that hexes don't fit a 2D array naturally. The library follows the approach Amit Patel popularised at Red Blob Games:

- **Cube coordinates for math.** Treat each hex as a point (q, r, s) on the plane q + r + s = 0. The six directions are the six permutations of (+1, −1, 0). Distance is `max(|dq|, |dr|, |ds|)`. A 60° rotation is a coordinate shuffle with sign flips: `(q, r, s) → (−r, −s, −q)`. Reflection is a swap.
- **Axial coordinates for storage.** Store (q, r) and derive s = −q − r on demand.
- **Cube rounding** snaps a fractional point to a hex: round each coordinate, then rebuild the one that moved most from the other two, so the constraint still holds. Both pixel picking and line drawing depend on it.
- **Line drawing** samples N + 1 points along the segment and rounds each one. When the line runs exactly along an edge, a sample lands on a tie. A tiny nudge (1e-6 in cube space) breaks ties consistently, and `nudge = −1` breaks them the other way.
- **Rings** start N steps out and walk N steps along each of the six directions. **Ranges** loop q over [−N, N] and clamp r so |s| ≤ N, which gives exactly 3N(N + 1) + 1 hexes with no distance checks. Two ranges intersect as a tighter box in cube space.
- **Layout** is a 2×2 matrix from axial to pixels and its inverse back. Pointy-top and flat-top differ only in the matrices and the starting corner angle. `pixelToHex` turns a mouse position into a tile.
- **Offset coordinates** (odd-r, even-r, odd-q, even-q) are what tile editors and save files use. They're converted to axial at the boundary. The parity test is `n & 1`, which also works for negative rows. **Doubled coordinates** are offered too, since they have no parity branch.
- **A\*** uses hex distance × cheapest step as its heuristic. It never overestimates, so paths stay optimal, and on open ground the search heads straight for the goal. **Dijkstra with a budget** produces the "where can this unit move" overlay of tactics games.
- **Field of view** casts a line to every hex in sight range. When a line grazes an edge, both tie-breaks are tried and the view counts as clear if either one is. Peeking past a single corner is allowed, and a gap only closes when both sides are blocked.

## Software engineering concepts

- **Immutable value objects.** `Hex` is a frozen-shaped `{ q, r }` created only through `hex()`, which rejects non-integers and turns `-0` into `0`. Without that, `hexKey(-0, 0)` and `hexKey(0, 0)` would be the same string but `toEqual` would disagree, a classic source of map lookup bugs.
- **Functions over classes for math.** Coordinate operations are small pure functions (`add`, `distance`, `ring`, `hexLine`). They tree-shake, compose, and test in isolation. Classes appear only where there's real state: `HexMap`, `MinHeap`, `World`, `Explorer`.
- **Dependency inversion in algorithms.** `findPath`, `reachable` and `fieldOfView` take a `StepCost` or `IsOpaque` function, not a map type. The same A* runs on a `HexMap`, a hard-coded test fixture, or a procedurally generated infinite world. Off-map hexes return `Infinity`, which keeps searches bounded, and `maxExpansions` adds a safety net for unbounded worlds.
- **Data-driven rules.** Terrain cost and opacity live in a `TERRAIN_RULES` table, and the generator's height bands live in `WorldConfig`. Balancing the game means editing data, not code.
- **Deterministic everything.** World generation takes an injected `mulberry32` RNG. The heap breaks priority ties by insertion order, so equal-cost paths never flip between runs. `Explorer.update(dt)` is the only place time enters, and a test checks that 33 frames and 132 frames over the same 1.1 s end in the same pose.
- **Fail loudly at the boundary.** Fractional coordinates, negative radii, bad sizes, negative step costs, `NaN` dt, and impossible cube triples all throw `RangeError` with a message, instead of producing quietly wrong geometry.
- **Model/view separation.** The renderer reads `explorer.overlay()` and `explorer.unitPose()` and nothing else. All 76 tests run in Node with no DOM.
- **Property-style tests with a seeded RNG.** Tests assert invariants over many random hexes: line length is distance + 1 and each step is adjacent, `pixelToHex ∘ hexToPixel` is the identity, offset conversions round-trip for all four kinds, distance obeys the triangle inequality, and ranges match a brute-force scan.

**Trade-offs**
- **String-keyed `HexMap` vs. a dense array.** A `Map<string, T>` handles any shape, holes and growth with one code path. The cost is building a string for every lookup. A game with a fixed rectangular board would store an array indexed by offset coordinates and convert once. A fixed hexagon can use axial (q, r) with a per-row offset.
- **Line-of-sight FOV vs. shadowcasting.** Casting a line to each hex is O(N³) in the radius, but it's obviously correct and reuses `hexLine`. At radius 10 it runs about 3,000 times a second (see `npm run bench`). Hex shadowcasting is O(N²) and more complex.
- **Permissive edge rule.** Accepting either tie-break means a unit can see past a single blocking corner. That suits most games. Stricter games use the stricter rule (both clear) or run line of sight between corners.
- **Allocation.** Every operation returns a fresh `Hex`. That's clean, and the benchmarks show it's fast enough: an A* detour across a 2,791-hex board takes about 3 ms. A tight inner loop could work on raw integer pairs or packed numeric keys instead.

## Architecture

```mermaid
flowchart LR
  subgraph core [src/core: pure TypeScript]
    Hex[hex.ts<br/>axial + cube math] --> Frac[fractional.ts<br/>cubeRound, hexLine]
    Hex --> Rings[rings.ts<br/>ring, spiral, range]
    Hex --> Offset[offset.ts<br/>offset + doubled]
    Frac --> Layout[layout.ts<br/>hex ↔ pixel, corners, fit]
    Rings --> Map[hexMap.ts<br/>HexMap + shapes]
    Heap[heap.ts] --> Search[search.ts<br/>A*, reachable]
    Frac --> FOV[fov.ts]
    Map --> World[world.ts<br/>seeded terrain, rules]
    RNG[rng.ts] --> World
    World --> Explorer[explorer.ts<br/>unit, mode, update dt]
    Search --> Explorer
    FOV --> Explorer
  end
  Input[pointer / keys] -->|pixelToHex| Explorer
  RAF[requestAnimationFrame] -->|dt| Explorer
  Explorer -->|overlay, unitPose| Render[view/renderer.ts<br/>Canvas 2D]
  Layout --> Render
```

## Build, run, and test

```bash
npm install
npm run dev     # explore at http://localhost:5173
npm test        # 76 unit tests (Vitest)
npm run bench   # A*, reachable, FOV and picking throughput
npm run build   # typecheck + production bundle
```

## Project structure

```
src/
├── core/
│   ├── hex.ts         # Hex type, directions, distance, rotation, reflection, keys
│   ├── fractional.ts  # fractional hexes, cube rounding, line drawing with nudges
│   ├── rings.ts       # ring, spiral, range, range intersection
│   ├── offset.ts      # odd/even-r/q offset and doubled coordinate conversion
│   ├── layout.ts      # pointy/flat orientations, hex ↔ pixel, corners, fitLayout
│   ├── hexMap.ts      # sparse HexMap<T> and hexagon/rectangle/triangle/parallelogram shapes
│   ├── heap.ts        # stable binary min-heap
│   ├── search.ts      # A* pathfinding and budgeted Dijkstra flood fill
│   ├── fov.ts         # line of sight and field of view
│   ├── world.ts       # seeded island generator, terrain cost/opacity rules
│   ├── explorer.ts    # demo model: unit walking with dt, query overlays
│   ├── rng.ts         # mulberry32
│   └── index.ts       # public API
├── view/renderer.ts   # Canvas 2D drawing of tiles, overlays, labels, unit
└── main.ts            # browser shell: input, RAF loop, HUD
tests/                 # hex, line, rings, offset, layout, hexMap, search, fov, world, explorer
benchmarks/            # vitest bench suite
```

## Possible extensions

- Hex shadowcasting FOV, benchmarked against the line-cast version
- Wraparound (cylindrical) maps for Civilization-style worlds, with distance and pathfinding that cross the seam
- A dense `HexGrid<T>` backed by a typed array for fixed boards, behind the same interface as `HexMap`
- Hex-corner and hex-edge coordinate systems for rivers, roads, and walls between tiles
- Hierarchical pathfinding (cluster the map into big hexes) for very large worlds
- A WebGL renderer that draws the whole map as one instanced mesh
