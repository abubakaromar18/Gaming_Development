# 041 — 2D Lights & Shadows

> Point lights and spotlights that cast hard or soft shadows, using visibility polygons built by an angular sweep, drawn in one WebGL2 draw call. They drive a small stealth game where the shadows count.

**Stack:** TypeScript + WebGL2 · **Level:** Advanced · **Track:** Graphics & Animation

## What it is

*The Lantern Vault*: collect seven gems in a dark vault while three guards patrol with spotlights. If you stand in their light, the "seen" meter fills; when it is full, you are caught. Walls, pillars and two rotating bars cast shadows that move as the guards walk. You carry your own lantern, which lights your way but does not give you away.

![The Lantern Vault: guard spotlights cut off by walls, glowing gems, and the player's lantern](docs/preview.jpg)

Press **V** to see the machinery: occluder segments in cyan, and the outline of every light's visibility polygon in yellow. Keys **1/2/3** switch between hard shadows and soft shadows with 6 or 16 samples.

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| WASD / arrows | Move | V | Show segments and polygons |
| Shift | Sneak: slower, harder to spot, smaller lantern | 1 / 2 / 3 | Hard, soft ×6, soft ×16 |
| P | Pause | R / N | Retry the layout / new seed |

## Gaming technique: shadows from visibility polygons

In a top-down 2D game, the area a light reaches is the area a viewer standing at the light could see. That area is the **visibility polygon** (also called an isovist). Fill it with the light's colour and falloff, and everything outside it is in shadow. No shadow maps, depth or ray marching are needed. The same polygon also answers gameplay questions such as "can the guard see me?" and "is this tile lit?". Games such as *Nox*, *Teleglitch*, *Monaco* and *Darkwood* use this kind of line-of-sight shape for vision, fog of war, and lighting.

### Building the polygon: angular sweep, O(n log n)

Imagine a ray from the light spinning through 360°. At each angle, the light reaches the nearest wall the ray hits. That nearest wall can only change where some wall starts or ends, so:

1. Reduce every occluder to segments, and split them where they cross (`splitAtIntersections`). Segments may now only touch at endpoints.
2. Turn each segment's endpoints into a *begin* and an *end* event, ordered by angle around the light.
3. Sweep the events in order, keeping the walls currently under the ray in a list sorted near-to-far.
4. Whenever the front wall changes, emit two vertices on the ray: one where it hits the old front wall and one where it hits the new one. Between events the outline follows the front wall, which is straight, so no other vertices are needed.

The parts that take care:

- **A comparison that stays valid as the ray turns.** For two non-crossing segments, one always lies entirely on one side of the other's line. If it lies on the light's side, it is in front at *every* angle the two share. So the active list never needs re-sorting: binary insertion with this test (`inFront`) keeps it ordered. This is why crossings must be split first.
- **Shared corners.** Pillar edges meet at corners, and several walls can begin at the same angle. Ends are processed before begins at equal angles, and the side tests probe points nudged 10⁻⁵ of the way inward from each endpoint, so walls that share a corner compare by their bodies rather than the corner itself.
- **The ±π seam.** The sweep starts pointing left (angle −π). Walls that straddle that ray start already active, end at their end angle, and begin again at their start angle for the rest of the turn. A `+ 0` in `atan2(dy + 0, dx)` turns `-0` into `+0`, so a corner exactly left of the light always gets +π, never −π.
- **Edge-on walls.** A wall whose line passes through the light covers no angle and is dropped. Without this it would produce a zero-width event pair.

### Making it fast and good-looking

- **Culling with a spatial grid.** A light of radius *r* cannot affect anything further than *r* away. So each light queries a uniform grid for nearby segments and is bounded by its own square rather than the world. In the benchmark below, this makes 32 small lights in a large level **88× faster**.
- **Soft shadows.** Real lamps have size, so near a shadow's edge only part of the lamp is visible, giving a penumbra. Each soft light is cast from *n* points on its disc, each at 1/n brightness, and the results are added. The points follow a **Vogel spiral** (golden-angle steps, √i radius): an even spread for any *n*, with no randomness, so the penumbra does not flicker.
- **One draw call for all lights.** Every visibility polygon is fan-triangulated from its light, which is valid because the polygon is star-shaped from that point. All lights are written into one interleaved vertex buffer, with per-vertex light centre, colour, radius and cone, and added into a half-float buffer with `ONE, ONE` blending. Shadows cost the GPU nothing: shadowed pixels are simply never covered.
- **HDR accumulation, then tone mapping.** Overlapping lights add past 1.0 in an `RGBA16F` target and are tone-mapped (`1 − e^(−x)`) during compositing. The renderer falls back to 8-bit, where overlaps clip, if the browser cannot render to floats.
- **Lights multiply the floor.** The composite pass multiplies a procedural flagstone floor by the light buffer. A low ambient term keeps unlit areas just visible.

## Software engineering concepts

- **An oracle for a tricky algorithm.** `computeVisibilityByRaycast` is the textbook "three rays per corner" method: O(n²), slow, and easy to trust. The property tests generate 40 random scenes, including overlapping shapes, and check the sweep against it in two ways: polygon area within 0.1%, and point by point against brute-force line of sight for over 4,000 random points. Differential testing like this covers the seam and shared-corner cases that are easy to miss when writing tests by hand.
- **The same polygon for pixels and rules.** `StealthGame` measures detection with the same `ShadowCaster` polygons the renderer fills, at five points on the player. If you look hidden on screen, you are hidden in the rules.
- **Functional core, imperative shell.** `src/core` (geometry, sweep, lights, mesh layout) and `src/game` (level, patrols, collision, rules) never touch the DOM or WebGL. Time arrives as `step(dt)`, and the gem layout and patrol phases come from a seed. A test replays 1,200 steps on two games and requires identical results.
- **Parse, don't validate.** `parseLevel(unknown)` turns JSON into a `Level` whose walls are convex and consistently wound, and whose routes, cones and spawn point are in bounds. Otherwise it throws a `LevelError` with the exact path, such as `guards[0].outerAngle`.
- **A data contract between CPU and GPU.** `LIGHT_ATTRIBUTES` in `core/lightMesh.ts` defines the vertex layout once. The CPU builder writes it, the renderer binds it, and a test checks offsets, colours pre-multiplied by sample weight, and that the triangles add up to the polygon area.
- **Allocation-aware hot paths.** `LightMeshBuilder` and the GL buffer grow geometrically and are reused. Grid queries de-duplicate with a per-query stamp instead of a `Set`.
- **Fixed-step simulation.** The game steps at 120 Hz, decoupled from the display rate (see project 001). Movement is broken into sub-steps no longer than half the player's radius, and a step that would end inside a wall is refused, so even a 250 ms hitch cannot tunnel the player through a wall. A stress test checks this.

**Trade-offs**
- **CPU polygons versus GPU shadow techniques.** Shadow-volume quads or 1D shadow maps on the GPU scale to more lights. But visibility polygons are exact, need no resolution tuning, and give gameplay code a real polygon to query. For a few dozen lights with culling, the CPU cost (1–2 ms per frame here) is small.
- **The O(n) list insert.** The active list is an array with binary search, so inserting is O(log n) comparisons plus an O(n) shift. A balanced tree would make inserts O(log n), but after culling each sweep sees about 10 segments, and an array wins at that size.
- **Splitting every frame.** The rotating bars make occluders change every step, so splitting runs every step, using the grid to find candidate pairs. A static/dynamic split, which pre-splits walls once, would help a level with many movers.
- **Soft shadows by supersampling.** *n* samples cost *n* sweeps. Analytic penumbra wedges are cheaper but much harder to get right where shadows overlap. With 16 samples, all lights take 1.7 ms in the benchmark.
- **Convex walls only.** This keeps triangulation and spawn checks simple. Concave shapes are written as several convex pieces, and the splitter handles where they overlap.

### Benchmarks

`npm run bench`. One run on a shared cloud VM, so compare the ratios rather than the absolute times:

| Work | Mean |
|------|------|
| One light, 47 segments: sweep / ray casting | 0.062 ms / 1.69 ms (27×) |
| One light, 335 segments: sweep / ray casting | 0.51 ms / 48.4 ms (95×) |
| One light, 3,150 segments: sweep / ray casting | 6.2 ms / 4,429 ms (714×) |
| 32 lights, 3,478 segments, 4000² world: grid-culled | 2.23 ms |
| Same, no culling, world bounds | 197 ms |
| Same, grid-culled, soft ×6 | 16.6 ms |
| Stealth game: one simulation step | 0.12 ms |
| Stealth game: all 11 display lights, soft ×16 | 1.75 ms |

## Architecture

```mermaid
flowchart LR
  JSON[vault.json] -->|parseLevel| Level
  Level --> Game[StealthGame<br/>patrols, collision, detection]
  Input --> Game
  Game -->|wall + spinner edges| Caster
  subgraph Core [src/core: pure]
    Caster[ShadowCaster] -->|split + grid| Grid[SegmentGrid]
    Caster -->|per light, per sample| Sweep[computeVisibility]
    Sweep --> Shapes[LightShape polygons]
    Shapes --> Mesh[LightMeshBuilder]
  end
  Shapes -->|pointInPolygon| Game
  Mesh -->|one VBO| LightPass[Light pass<br/>additive, RGBA16F]
  LightPass --> Composite[Floor × light<br/>tone map]
  Composite --> Shapes2[Walls, gems, actors] --> HUD
```

```
  light ●──────────────────────▶ ray at angle θ
         ╲   active list (near → far):  [wall B, wall A, bounds]
          ╲
   wall A  ╲  ┃ wall B                  front changes at B's end:
   ━━━━━━━━━╲━┃━━━━━━                   emit hit(B), hit(A)
             ╲┃
```

## Build, run, and test

```bash
npm install
npm run dev     # play at http://localhost:5173 (?seed=7 picks a layout)
npm test        # 57 unit and property tests (Vitest)
npm run bench   # sweep vs. ray casting, culling, soft shadows
npm run build   # typecheck + production bundle
```

The tests cover the core and game logic and need no browser. The WebGL layer was checked by rendering the production build in headless Chromium (SwiftShader). That is how the preview image was made.

## Project structure

```
src/
├── core/                    # pure: no DOM, no WebGL
│   ├── math.ts              # vectors, rects, angles
│   ├── segment.ts           # intersection, clipping, splitting
│   ├── polygon.ts           # area, containment, convexity, fans
│   ├── segmentGrid.ts       # uniform-grid spatial hash
│   ├── visibility.ts        # the angular sweep
│   ├── visibilityReference.ts # O(n²) ray-casting oracle, line of sight
│   ├── light.ts             # lights, falloff, Vogel disc samples
│   ├── shadowCaster.ts      # culling, soft samples, illumination queries
│   ├── lightMesh.ts         # GPU vertex layout and builder
│   ├── rng.ts               # seedable PRNG
│   └── index.ts
├── game/                    # pure stealth rules
│   ├── level.ts             # parseLevel with path-precise errors
│   ├── patrol.ts            # constant-speed closed-loop paths
│   ├── collision.ts         # circle vs. segments
│   └── stealthGame.ts       # simulation, detection, gems
├── levels/vault.json
├── render/                  # WebGL2 and canvas
│   ├── gl.ts                # program helpers, HDR light target
│   ├── shaders.ts           # light, composite, shape shaders
│   ├── lightRenderer.ts     # one-draw-call light accumulation
│   ├── sceneRenderer.ts     # floor composite, shape batches
│   └── hud.ts               # meters and stats overlay
└── main.ts                  # loop, input, wiring
tests/                       # geometry, visibility, lighting, game
bench/visibility.bench.ts
docs/preview.jpg
```

## Possible extensions

- Normal-mapped sprites: pass light positions to the sprite shader for per-pixel shading inside the lit area
- GPU shadow casting (1D shadow maps or shadow-volume quads) for hundreds of lights, compared against this CPU version
- Static/dynamic occluder split, so only moving walls are re-split each step
- Guards that react: investigate the last place the player was seen, using the same visibility test
- Coloured or translucent occluders (stained glass) by tinting instead of blocking
- Fog of war: render the player's own visibility polygon as a mask over unexplored areas
