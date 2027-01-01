# 052 — Metaball Rendering

> A WebGL2 lava lamp: wax blobs that merge and split as liquid shapes, drawn from a metaball field with three falloff kernels and two GPU strategies (per-pixel gather and additive splat). The edges are anti-aliased from the field's gradient, and marching squares gives the CPU the same outlines.

**Stack:** TypeScript + WebGL2 · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

Blobs of wax are heated at the bottom of a tank and cooled at the top. They rise, cool, sink and circulate, and wherever they come close they melt into one shape with smooth necks between them. The simulation only moves circles. The liquid look comes entirely from the renderer.

![Top left: lit "lava" style with the CPU's marching-squares contours (white) over the GPU image. Top right: toon style. Bottom left: field debug view with iso lines. Bottom right: 1000 balls through the splat path](docs/preview.jpg)

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| K | Kernel: Wyvill, inverse square, Gaussian | A | Anti-ball cutter follows the pointer |
| M | Field mode: per-pixel or splat | O | Show marching-squares outlines |
| S | Style: lava, toon, field | N | New seed |
| + / − | More or fewer balls (up to 4096) | Space | Pause |
| [ / ] | Lower or raise the threshold | H | Hide the HUD (Shift reverses K/M/S) |
| Drag | Stir: pull blobs in (Shift: push away) | | |

URL options set the starting state, for example `?kernel=gaussian&mode=splat&style=toon&count=400&seed=3&threshold=1.2`. A bad value is ignored and listed in the corner, so it doesn't break the page.

The HUD shows the kernel, the field mode actually used and why, how many separate blobs and holes exist right now, their area, and how many kernel evaluations each strategy would need for this frame.

## Gaming technique

### The field

A metaball is a point with a radius whose influence falls off with distance. The field is the sum of all of them, F(p) = Σ wᵢ · k(|p − cᵢ|², rᵢ²), and the visible surface is the iso-contour F(p) = threshold. Where two balls are close, their tails add up above the threshold in the gap between them, so a neck forms. As they separate it thins and snaps. Nothing tracks the topology. It falls out of a sum and a comparison.

Games use this for anything that should look like liquid or goo: slime enemies that split and recombine (*Gish*, *World of Goo*'s blobs), fluid particles drawn as a surface (the water in *PixelJunk Shooter*, screen-space fluid in many engines), soft UI "gooey" transitions, and procedural shapes in games like *Spore*. 2D games usually use a screen-space field like this one. 3D games polygonise a 3D field with marching cubes or ray-march it.

### Three kernels

All three are normalised so a lone ball of weight 1 crosses threshold 1 exactly at its radius (`core/kernels.ts`). `radius` therefore means "how big it looks alone" whichever kernel is active, and switching kernels only changes how the blobs blend.

| Kernel | k(d², r²) | Reach | Character |
|--------|-----------|-------|-----------|
| Wyvill | (64/27)(1 − d²/4r²)³ | exactly 2r | The game default: no sqrt or exp, compact support, smooth at the edge of its reach |
| Inverse square | r²/d² (centre clamped) | infinite, truncated at 8r | The original "blobby" field. Blobs reach for each other from far away, and every ball touches every pixel |
| Gaussian | exp(1.5(1 − d²/r²)) | infinite, truncated at ≈1.94r | The softest, most liquid blend, at one exp per ball per pixel |

Everything is written in terms of squared distance, so no square root is taken per ball. The two infinite kernels are cut off where a ball contributes less than 1/64 of the threshold (`TRUNCATION`). The CPU reference and both GPU paths apply the same cut, so they agree exactly.

### Two ways to evaluate the field on the GPU

`core/renderPlan.ts` decides. `render/renderer.ts` carries it out.

- **Per-pixel (gather).** One full-screen pass. The fragment shader loops over a uniform array of up to 64 balls (2 × vec4 each, inside WebGL2's guaranteed 224 uniform vectors) and sums value, gradient and colour. It is exact and simple and needs no extra memory. The cost is pixels × balls.
- **Splat (scatter).** Each ball is drawn as an instanced quad the size of its support, into two RGBA16F render targets at once (MRT) with additive blending. Target 0 gets the value and gradient and target 1 gets the colour sums. A composite pass then reads both with `texelFetch` and shades each pixel. The cost is the summed quad area plus one shading pass, so thousands of small balls are cheap. It needs `EXT_color_buffer_float`.

The HUD prints both costs every frame. At 18 full-size blobs on a 1600×900 viewport, per-pixel is 26 M evaluations and splat about 3 M. With 1000 small balls, per-pixel can't run at all (and would cost 1.4 G), while splat needs about 6 M. If the request can't be met, the plan falls back with a reason. Over 64 balls it switches to splat. Without float targets it uses per-pixel and drops the overflow.

### Anti-aliasing and shading from the gradient

A hard `F ≥ threshold` test gives jagged edges. Both paths also compute the gradient ∇F analytically, since each kernel has a closed-form derivative. From it, `core/shading.ts` gets:

- **Signed distance** to the surface, (F − T)/|∇F|, which is accurate near the edge. Coverage is `clamp(0.5 + distance / pixelSize)`, so the edge is soft over exactly one device pixel at any zoom, with no supersampling. A test checks this for every kernel at three pixel sizes.
- **A bevel normal.** At the rim it points outward along −∇F, and it turns toward the viewer `bevel` world units inside. Every kernel then gets the same rounded-bead profile, lit with Lambert diffuse and Blinn-Phong specular.
- **A gradient floor.** Where two blobs pinch together the gradient passes through zero at a saddle point. The raw distance estimate explodes there, and the first version showed sparkling pixels in every neck. Flooring |∇F| at 0.6·T keeps distances finite and tilts the normal toward the viewer.
- **Colour blending.** Each ball's colour is weighted by its positive contribution, so a neck between a red and a yellow blob is orange. Anti-balls carve the shape without tinting it.

The three styles use the same inputs. *Lava* has lighting and a halo just outside the surface, *toon* is a flat fill with a fixed-width ink outline in pixels, and *field* is a heat map with iso lines every 0.25·T, for seeing what each kernel really does.

### Negative balls and holes

The **A** cutter is a ball with weight −1.6. It subtracts from the field, so it dents blobs, splits them, or punches holes through their middles. Games use the same trick for damage, bites and doors in goo.

### Marching squares: giving the CPU the shape back

The GPU picture can't cheaply tell game code where the blobs are. `core/contours.ts` samples the field onto a grid and traces the iso-lines. Each cell is classified by which corners are inside, and crossings are placed by linear interpolation along the edges. The grid has a virtual ring of "outside" nodes around it, so shapes touching the border still close, and every crossing belongs to exactly two cells, so segments always chain into closed loops (checked as an invariant). Saddle cells are resolved with the cell-centre average. Loop nesting depth separates blobs (even) from holes (odd).

The demo uses this for the HUD's blob count, hole count and area, and for the **O** overlay, which lines up with the GPU edges. A game would use the same contours for collision outlines, spawning particles along the surface, or "the slime split in two" events.

### The lava lamp

`core/simulation.ts` is a small relaxation oscillator. Wax warms only in the bottom quarter of the lamp and cools only in the top quarter, and the middle insulates. Buoyancy is proportional to temperature minus 0.5. A blob therefore sits on the heater until it turns buoyant, rises while still warm, cools at the cap, and sinks while still cold. An earlier version let every blob exchange heat with the liquid at every height. As a damped system it settled halfway up, and the test "a blob keeps travelling between heater and cap" caught it. Soft pairwise repulsion keeps blobs jostling instead of collapsing into one point, and pointer stirring adds a radial force. Past 48 blobs, radii shrink with 1/√count so total wax area stays roughly constant.

## Software engineering concepts

- **A CPU reference for every shader.** `sampleField` is the per-pixel shader, `shade` is the shading, and the kernel functions are the GLSL kernels. `render/shaders.ts` generates GLSL from the same constants (reach, scale, sharpness, bevel, light, ramps), and tests check the constants appear and that every uniform the renderer binds is declared. The rendered image was then checked in headless Chromium: per-pixel and splat output match, and the CPU contour overlay sits on the GPU edges.
- **Gather versus scatter, twice.** The same trade-off appears on the GPU (per-pixel versus splat) and on the CPU (`sampleField` per node versus `sampleGrid` per ball). A test checks that scatter and gather give the same grid for every kernel, including anti-balls, and the benchmark measures the difference.
- **One data layout, two consumers.** `packBalls` writes `[x, y, r, w][r, g, b, support]` once. The per-pixel program uploads it as `uniform vec4[]` and the splat program binds the same bytes as per-instance attributes with `vertexAttribDivisor`.
- **Plan, then execute.** `planRender` is pure. It takes the requested mode, the balls, the kernel, the viewport and the device capabilities, and returns the mode used, how many balls to draw, typed warnings and cost estimates. Every fallback rule is unit-tested, and the HUD text comes from the same plan. The renderer makes no decisions of its own.
- **Functional core, imperative shell.** `src/core` and `src/app` never touch the DOM or WebGL. Time comes in through `step(dt)` under a fixed 120 Hz stepper, and randomness (placement, sizes, wobble) through an injected seeded `Rng`. `LavaLamp.withBlobs` builds exact states for tests and scripted scenes.
- **Parse, don't validate.** `parseLaunchOptions` turns the query string into typed options and gives one readable message per bad value. `packBalls` and the lamp constructor reject invalid input with named errors instead of sending NaNs to the GPU.
- **Shader variants by specialisation.** The kernel is compiled into each program as a function, and programs are cached per kernel, so the inner loop has no branch on kernel type. Style is a uniform branch, because it is uniform across the whole frame.

**Trade-offs**
- **Per-pixel versus splat.** Per-pixel needs no extension and no extra memory, and it's exact, but it caps at 64 balls and does pixels × balls work. Splat scales to thousands but needs float render targets, two extra full-screen RGBA16F textures (16 bytes per pixel), and blending bandwidth. Half floats hold about 3 significant digits, which is enough for a value near 1 and its gradient. A half-resolution field would halve the memory at the cost of softer necks.
- **Truncating infinite kernels.** Cutting inverse square at 8r makes splat possible and keeps all paths identical, but many overlapping tails can add up to a visible difference from the true field. Compact Wyvill avoids the question, which is why it is the default.
- **Distance from the gradient, not from `fwidth`.** The analytic estimate works the same on the CPU, so it can be tested. It is wrong far from the surface and at saddles, which the gradient floor handles. Screen-space derivatives (`fwidth`) would need no gradient but can't be reproduced in a unit test.
- **Marching squares every 4th frame on a 0.08-unit grid.** That takes about 1–2 ms on the CPU, enough for counts and outlines, not for pixel-exact collision. A game wanting finer contours would sample only around the blobs, or read the splat texture back asynchronously.
- **O(n²) blob separation.** Fine at these counts (4096 balls is the rendering stress test, and the physics stays smooth at a few hundred). A spatial hash would be the next step.

### Benchmark

`npm run bench` compares the two CPU grid strategies on the 201×113 contour grid (one laptop-class core, Node 22):

| Balls | Gather (per node, all balls) | Scatter (per ball, its support) | Scatter + marching squares |
|-------|------------------------------|---------------------------------|----------------------------|
| 18 | 3.0 ms | 0.04 ms | 0.74 ms |
| 200 | 19 ms | 0.33 ms | 2.1 ms |

Gather here also computes the gradient and colour and allocates a sample per node, so part of the gap is that extra work. The shape of the result is the point: scatter's cost follows ball area, not grid size × ball count.

## Architecture

```mermaid
flowchart LR
  subgraph Core [src/core and src/app: pure]
    Lamp[LavaLamp<br/>step dt, seeded Rng] --> Balls[Ball list<br/>+ cutter]
    Balls --> Plan[planRender<br/>mode, count, warnings, costs]
    Balls --> Grid[sampleGrid scatter] --> MS[extractContours<br/>marching squares]
    MS --> HUD[HUD: blobs, holes, area]
    Kernels[kernels.ts] -.mirrored.-> GLSL
    Shading[shading.ts] -.mirrored.-> GLSL
  end
  Balls --> Pack[packBalls<br/>2 × vec4 per ball]
  Plan --> R{MetaballRenderer}
  Pack --> R
  R -->|per-pixel| PP[Full-screen loop shader]
  R -->|splat| SP[Instanced quads, additive<br/>MRT RGBA16F: value+grad, colour] --> CP[Composite shader]
  GLSL[render/shaders.ts] --> PP & SP & CP
  MS --> OV[Canvas 2D outline overlay]
```

```
 two balls, field along the line through them        one pixel at the edge
                                                     
 F ▲     ●               ●                           sd = (F − T) / |∇F|
   │    ╱ ╲             ╱ ╲                          coverage = clamp(0.5 + sd/px)
 T ┼---╱---╲───────────╱---╲---  apart: two blobs     ┌───┬───┬───┐
   │  ╱     ╲_________╱     ╲                         │ 1 │0.6│ 0 │  one soft pixel
   │ ╱        ╲     ╱         ╲                       └───┴───┴───┘  at any zoom
   │      ●  ╱‾‾‾‾‾╲  ●                              
 T ┼-----╱--╱-------╲--╲-----   close: neck above T → one blob
   └──────────────────────────► x
```

## Build, run, and test

```bash
npm install
npm run dev     # http://localhost:5173 (try ?mode=splat&count=1000 or ?style=field&kernel=inverse-square)
npm test        # 103 unit tests (Vitest), no browser or GPU needed
npm run bench   # gather vs scatter vs marching squares on the CPU
npm run build   # typecheck + production bundle
```

The tests cover the kernels, field, contours, shading reference, simulation, render plan, packing, options, HUD and the generated shader sources. The WebGL2 layer was checked by running the production build in headless Chromium (SwiftShader) for every style and both field modes, with no errors. `docs/preview.jpg` comes from those runs.

## Project structure

```
src/
├── core/                 # pure: no DOM, no WebGL
│   ├── kernels.ts        # Wyvill, inverse-square, Gaussian: value, derivative, reach
│   ├── field.ts          # Ball, sampleField (gather reference), sampleGrid (scatter)
│   ├── contours.ts       # marching squares, loop nesting, blob count, area
│   ├── shading.ts        # signed distance, coverage, bevel normal, styles (GLSL reference)
│   ├── simulation.ts     # lava lamp: heat zones, buoyancy, stirring, separation
│   ├── renderPlan.ts     # per-pixel vs splat decision, fallbacks, cost estimates
│   ├── packing.ts        # 2 × vec4 per ball GPU layout
│   ├── viewport.ts       # letterboxed world → device-pixel mapping
│   ├── color.ts          # RGB, ramps, wax temperature colours
│   ├── fixedStep.ts      # fixed-timestep accumulator
│   ├── rng.ts            # seedable PRNG (Mulberry32)
│   └── index.ts
├── app/                  # pure app logic
│   ├── options.ts        # URL options with per-field error messages
│   └── hud.ts            # HUD text
├── render/               # WebGL2 and Canvas 2D
│   ├── shaders.ts        # GLSL generated from the core constants
│   ├── renderer.ts       # programs, MRT float targets, instancing, both passes
│   ├── overlay.ts        # contour overlay
│   └── gl.ts             # compile/link helper with uniform lookup
└── main.ts               # wiring: input, fixed step, plan, render, HUD
tests/                    # Vitest suites for everything above except WebGL calls
bench/field.bench.ts      # gather vs scatter benchmark
```

## Possible extensions

- **Half-resolution splat field** with a bilateral upsample, and a measurement of the quality and bandwidth trade-off.
- **Tile-binned per-pixel**: bin balls into screen tiles on the CPU (or in a compute-like pass) so each pixel loops only over nearby balls, removing the 64-ball cap without float targets.
- **Blob physics from contours**: treat each marching-squares loop as a soft body, or merge and split game entities when the blob count changes.
- **Screen-space fluid**: drive the balls from an SPH simulation (project 077) and render them through the splat path.
- **Refraction and caustics**: use the bevel normal to offset a background texture lookup for glassy water.
- **3D metaballs**: ray-march the same kernels with the distance estimate as the step size, or polygonise with marching cubes.
