# 042 — Pixel-Perfect Scaling & CRT Shaders

> A 320×180 indexed-colour harbour scene, scaled to any window with integer, sharp-bilinear, fit or stretch modes, recoloured by palette swaps, animated by colour cycling and per-scanline palettes, and finished with a WebGL2 CRT shader whose maths is specified and tested in TypeScript.

**Stack:** TypeScript + WebGL2 · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A small dusk scene drawn the way 8- and 16-bit hardware drew: one palette index per pixel in a 320×180 byte buffer. A water surface flows, a lighthouse blinks and stars twinkle, all without redrawing a pixel. The GPU turns indices into colour and then presents the picture with one of several post effects. A HUD shows the exact viewport, how many screen pixels each art pixel covers, and warns when a setting will look wrong.

![Left: integer 4× with nearest sampling. Right: the same frame through the consumer-TV CRT preset](docs/preview.jpg)

| Key | Action | Key | Action |
|-----|--------|-----|--------|
| 1 / 2 / 3 / 4 | Integer / sharp / fit / stretch | P | Fade to the next palette (dusk, night, handheld, amber) |
| C | CRT preset: off, consumer, monitor, arcade | T | Calibration test pattern |
| A | Pixel aspect: 1:1, 8:7, 6:5 | N | New seed (hills, stars, boats) |
| Space | Pause | H | Hide the HUD (Shift reverses C/A/P) |

URL options pick the starting state, for example `?scale=sharp&crt=arcade&aspect=8:7&theme=night&seed=4&pattern=1`. A bad value is ignored and listed in the corner, rather than breaking the page.

## Gaming technique

### 1. Pixel-perfect scaling

Pixel art has a fixed resolution and has to be enlarged to the player's window. At 1366×768, 320×180 fits 4.27 times. With nearest-neighbour sampling, 4.27× means some art pixels get 4 screen columns and others get 5. A checkerboard becomes a pattern of fat and thin squares, and scrolling makes it shimmer. The four modes trade that off:

| Mode | How | Result |
|------|-----|--------|
| `integer` | Largest whole k with k·w ≤ W and k·h ≤ H, centred | Every pixel is k×k. Black borders. |
| `fit` | Largest fractional scale that fits | Fills more of the screen. Pixels are uneven (4/5 px). |
| `sharp` | `fit` rectangle, sharp-bilinear filter | Fills the screen. Edges get one blended pixel instead of uneven widths. |
| `stretch` | Whole window | Distorted. Included for comparison. |

![1-px checkerboard at integer 4×, fit 4.27× nearest, and fit 4.27× sharp bilinear](docs/scaling-zoom.png)

The details that make it really pixel-perfect:

- **Device pixels, not CSS pixels.** On a 2× display, a 1280×720 CSS canvas has 2560×1440 real pixels. The canvas backing store is sized from `ResizeObserver`'s `device-pixel-content-box`, so the browser never rescales the result.
- **Sharp bilinear** (`core/filtering.ts`). Inside each texel the sample point is pinned to the texel centre, so hardware bilinear filtering returns the pure colour. Only in the last half screen pixel on each side of a texel edge does it slide across. Edges blend over exactly one screen pixel at any scale, and a test checks that.
- **Non-square pixels.** NES/SNES output and DOS 320×200 were shown on 4:3 tubes, so their pixels were wider than tall (8:7, 6:5). With integer scaling, the two axes need different whole numbers. `chooseIntegerScale` searches the (kx, ky) pairs and takes the largest one within 2% of the requested shape. If none is close enough, it takes the closest. DOS 320×200 at 6:5 on 1080p comes out as exactly 6×5.
- **Input mapping.** The HUD shows the art pixel under the pointer, found with `screenToVirtual`. A game would use the same function for mouse aiming.

Shipped games such as *Celeste*, *Shovel Knight* and *Stardew Valley* render at a low internal resolution and scale up. Their settings menus usually offer "integer scaling" or "pixel-perfect" as an option, because of the letterbox trade-off above.

### 2. Indexed colour and palette effects

The scene only writes palette indices (`demo/themes.ts`). The GPU's first pass replaces each index with a colour. This makes these effects nearly free:

- **Palette swap.** A different palette recolours the whole screen. *Handheld* and *amber* aren't separate art: they snap every resolved colour to a 4-shade ramp by brightness (`quantizeToRamp`). **P** fades between palettes by blending them row by row.
- **Swap tables.** A 256-byte index→index table applied while blitting. The three boats are one sprite with three hull tables, and their reflections are the same sprite blitted upside down through a *silhouette* table that maps every colour to one dark water colour. Classic uses: player 2's colours, team colours, damage flashes.
- **Colour cycling** (`core/cycling.ts`). Rotating the colours of a run of indices over time. The water is four indices in diagonal streaks: cycling them, with crossfaded steps, makes the waves flow. The lamp is a two-index cycle and the stars a two-index twinkle. A test checks that the water's pixels stay the same while its colours change.
- **Per-scanline palettes** (`core/rasterPalette.ts`). The palette texture is 256 × 180, one palette per row, recreating the Amiga copper and SNES HDMA trick of rewriting colour registers during the frame. The whole sky is one index (`SKY`), and its per-line colour makes a smooth gradient (113 distinct colours at dusk). Below the horizon, the water colours fade toward the sky colour near the horizon.
- **Ordered dithering.** The moon's halo is a Bayer 4×4 pattern of two colours. On a CRT, the blur blends that into an in-between shade, which is what the artists of the time drew for.

### 3. The CRT shader

`core/crt.ts` is the specification. `render/shaders.ts` is the port, and it takes its constants from the TypeScript. For every screen pixel:

1. **Curvature.** Barrel distortion maps the screen point to a source point. The edge midpoints stay fixed, so the corners curve off the picture and go black.
2. **Horizontal sampling** with sharp bilinear, so columns stay crisp.
3. **Beams.** The two nearest source rows each add their light, weighted by a Gaussian of distance from the row centre. Brighter rows get a wider Gaussian (σ 0.22 → 0.40 rows), which is how a real beam blooms. At `scanlines = 0` the weights fall back to a hard 1:0 split, which is exactly nearest sampling.
4. **Glow.** A 5-tap horizontal blur of the nearest row is added, so light bleeds from bright pixels.
5. **Phosphor mask.** An aperture grille (R, G, B columns) or a slot mask (plus staggered dark gaps every 4 rows), in screen pixels. The tests check that one mask tile gives every channel the same total, so the mask doesn't tint the image.
6. **Brightness and vignette**, then re-encode gamma. Beams and glow are summed in linear light (gamma 2.2), as real phosphor light adds.

`planFrame` knows the CRT's limits. Scanlines at a fractional row height (`fit` at 4.27×) beat into a moiré, and below 3 rows per source row the gaps are too thin to read. Both show as HUD warnings. This is the practical reason CRT shaders are usually paired with integer scaling.

## Software engineering concepts

- **A CPU reference for every shader.** `shadeCrt` and `sharpBilinearCoord` are written as plain functions and unit-tested. With every effect off, the CRT reproduces the source exactly. Scanline gaps emit under 60% of a row centre's light, curved corners are black, glow spills onto dark neighbours, and masks are colour-neutral. The GLSL mirrors them function by function and interpolates `GAMMA`, the beam widths and the glow kernel from the TypeScript, so the constants can't drift. Tests also check that every uniform the presenter binds is declared in the shader source.
- **Plan, then execute.** `planFrame(config, source, output)` returns plain data: viewport, filter, pixel span widths, and typed warnings. `Presenter` just carries it out in two passes. Every decision, including "this will moiré", is tested without a GPU, and the HUD prints the same plan.
- **Functional core, imperative shell.** `src/core` and `src/demo` never touch the DOM or WebGL. Time comes in through `step(dt)` and colour cycling through an explicit `time`, and the hills, stars, wave offsets and boats come from a seeded `Rng`. A test runs two scenes for 300 steps and requires identical frames.
- **Parse, don't validate.** `parseCrtSettings(unknown, base)` turns untrusted input into a `CrtSettings`, or throws a `CrtSettingsError` that names the field and its range. `parseLaunchOptions` reads the query string and keeps the defaults for bad values, with one message per problem.
- **Data-oriented framebuffer.** The whole game image is a `Uint8Array`. Blits clip once per row, and the swap table is a 256-byte lookup rather than a branch. Each frame uploads 57.6 KB of indices and 184 KB of palettes.
- **Fixed-step simulation.** The scene steps at 60 Hz, separate from the display rate (see project 001). Boat positions stay fractional and are rounded only when drawn (pixel snapping), so slow boats move evenly without blurry sub-pixel positions.
- **Hard-to-misuse state.** `Crossfade` refuses a new fade while one is running, so mashing **P** can't cause a jump from a half-blended palette to a different one. Unused palette slots are magenta, so drawing with an undefined index is obvious on screen.

**Trade-offs**
- **Integer scaling versus screen use.** Integer mode wastes up to almost one scale step of the screen as border (at 1366×768, 6% of the width and height). Sharp bilinear fills the space at the cost of a soft one-pixel edge. Neither wins everywhere, so both are offered.
- **Two passes instead of one.** The palette lookup could be folded into the present shader. A separate RGB target lets the present pass use hardware bilinear filtering (impossible on an integer index texture), and keeps each shader small. The cost is one 320×180 render-target write per frame.
- **Uploading 180 palettes per frame.** Real hardware changed registers mid-frame. Here the whole 256×180 palette image is rebuilt and uploaded each frame. It's simple and well within budget. A game with static palettes would upload only when something changes.
- **Duplicated maths.** The CRT exists twice, in TypeScript and GLSL. That costs some upkeep, but it is what makes the shader testable in CI without a GPU. Shared constants and the uniform test catch the most likely drift. A pixel-diff test against a headless WebGL render would catch the rest.
- **Gamma 2.2 instead of exact sRGB.** It's a cheap power curve rather than the piecewise sRGB transfer function. The difference is below what the CRT effects change anyway.

## Architecture

```mermaid
flowchart LR
  subgraph Core [src/core and src/demo: pure]
    Scene[HarborScene<br/>step dt, seeded] -->|indices| FB[IndexedSurface 320×180]
    Theme[Themes + Crossfade] --> Lines
    Cycles[cycleColors time] --> Lines[resolve per-scanline palettes]
    Lines --> PI[PaletteImage 256×180]
    Cfg[scale mode, aspect, CRT preset] --> Plan[planFrame<br/>viewport, filter, warnings]
  end
  FB -->|R8UI| P1[Pass 1: palette lookup]
  PI -->|RGBA8| P1
  P1 -->|RGBA 320×180| P2{Pass 2: present}
  Plan --> P2
  P2 --> N[nearest] & S[sharp bilinear] & CRT[CRT]
  Plan --> HUD[HUD text]
```

```
 integer mode, 1366×768 window          one source row through the CRT
 ┌───┬──────────────────────┬───┐
 │   │ 1280×720 picture     │   │       row r    ██████████  beam centre
 │43 │ every art pixel 4×4  │43 │                ▓▓▓▓▓▓▓▓▓▓  Gaussian falloff
 │px │ (24 px bars top and  │px │                ░░░░░░░░░░  gap between rows
 │   │  bottom)             │   │       row r+1  ██████████
 └───┴──────────────────────┴───┘
```

## Build, run, and test

```bash
npm install
npm run dev     # http://localhost:5173 (try ?crt=arcade or ?pattern=1&scale=fit)
npm test        # 100 unit tests (Vitest), no browser needed
npm run build   # typecheck + production bundle
```

The tests cover the core and demo logic and the shader sources. The WebGL2 layer was checked by rendering the production build in headless Chromium (SwiftShader) for every scale mode, CRT preset and palette. The images in `docs/` come from those runs.

## Project structure

```
src/
├── core/                  # pure: no DOM, no WebGL
│   ├── scaling.ts         # viewport modes, integer kx:ky search, span widths, input mapping
│   ├── filtering.ts       # sharp-bilinear coordinate (reference for the GLSL)
│   ├── palette.ts         # colours, palettes, ramps, swap tables
│   ├── cycling.ts         # colour cycling with optional blending
│   ├── rasterPalette.ts   # one palette per scanline, packed as a texture
│   ├── surface.ts         # indexed framebuffer, sprites, blits, Bayer dither
│   ├── crt.ts             # CRT settings, presets, parsing, reference shading
│   ├── framePlan.ts       # viewport + filter + warnings for a frame
│   ├── crossfade.ts       # timed palette fades
│   ├── rng.ts             # seedable PRNG
│   └── index.ts
├── demo/                  # pure scene content
│   ├── themes.ts          # colour slots and four palettes
│   ├── harbor.ts          # the scene and its per-line palette resolution
│   ├── terrain.ts         # midpoint-displacement ridgelines
│   ├── testPattern.ts     # calibration screen
│   ├── options.ts         # URL options with error messages
│   └── hudText.ts         # HUD wording
├── render/                # WebGL2
│   ├── gl.ts              # program and texture helpers
│   ├── shaders.ts         # palette, nearest, sharp, CRT shaders
│   └── presenter.ts       # executes a FramePlan in two passes
└── main.ts                # loop, input, resize, wiring
tests/                     # scaling, palette, surface, crt, framePlan, demo
docs/                      # preview images
```

## Possible extensions

- A pixel-diff test that renders the CRT shader in headless WebGL and compares it with `shadeCrt`
- Composite-video artefacts: NTSC colour bleed and dot crawl, which some games' dithering relied on
- A multi-pass bloom (downsample and blur) instead of the 5-tap glow
- Raster effects beyond palettes: per-line horizontal offsets for wavy heat haze or Mode 7-style floors
- Phosphor persistence: blend in a fraction of the previous frame for CRT-style motion trails
- A user-editable CRT panel with sliders, saved through `parseCrtSettings`
