# 043 — Screen Transitions & Post FX

> Four shader-driven scene transitions (fade, angled wipe, iris and noise dissolve with a burning edge) plus a chromatic aberration pass that flares on hits and scene cuts. All the math is pure, testable Go, and the Kage shaders mirror it line for line.

**Stack:** Go + Ebitengine · **Level:** Starter · **Track:** Graphics & Animation

## What it is

An Ebitengine demo that moves between three procedurally drawn scenes (dawn hills, a night city, a reef). Press Space and the screen changes scene with the selected transition. Press H for a "hit" and the image splits into red and blue fringes that settle back within a fraction of a second.

![contact sheet](docs/fxsheet.png)

The sheet above was rendered with no GPU by `cmd/fxsheet`, a CPU reference renderer that uses the same formulas as the shaders. Rows from top to bottom: **fade**, **wipe**, **iris**, **dissolve** (columns step progress from 0 to 1), then **chromatic aberration** (strength 0 to 10 px at the corners).

```
 fade            wipe            iris            dissolve           aberration
┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐       ┌──────────┐
│▒▒▒▒▒▒▒▒▒▒│    │████▓▒░   │    │   ░▒▒░   │    │██ ░█▓  █░│       │ R▐█▌B    │
│▒▒▒▒▒▒▒▒▒▒│    │█████▓▒░  │    │  ▒████▒  │    │░██▓ ░██  │       │  R▐█▌B   │
│▒▒▒▒▒▒▒▒▒▒│    │██████▓▒░ │    │   ░▒▒░   │    │ █▓░ ██▓░ │       │   R▐█▌B  │
└──────────┘    └──────────┘    └──────────┘    └──────────┘       └──────────┘
 every pixel     soft edge        circle from     noise order +      red sampled
 mixes at once   sweeps at angle  a focus point   glowing embers     outward, blue in
```

## Gaming technique

### Transitions are masks

A scene transition draws **both** scenes to offscreen textures, then runs one full-screen fragment shader that decides for every pixel how much of the new scene to show. That's how Unity's and Godot's transition assets work, and how the 2D "fade to black", "iris out" and "burn away" cuts of many indie games are done.

Every shaped transition here uses the same trick (`core/transition/mask.go`):

1. Give each pixel a scalar **key** in `[0, 1]`:
   - **wipe:** position along the travel direction, rescaled so the screen corners span exactly 0..1 at any angle;
   - **iris:** distance from the focus point, corrected for aspect ratio so the circle stays round, divided by the distance to the farthest corner;
   - **dissolve:** the value of a pre-baked noise texture.
2. Sweep a **front** across key space. Pixels behind the front show the new scene, and `smoothstep(front − softness, front, key)` gives a soft band instead of a jagged edge.
3. **Dissolve** adds glow just ahead of the front, `behind × (1 − smoothstep(front, front + edgeWidth, key))`, so pixels about to vanish smoulder first.

The front runs from `−edgeWidth` to `1 + softness`, not 0 to 1. With 0 to 1, the soft band and the glow would already touch pixels at progress 0 and never quite finish at progress 1, and the first and last frames would "pop". The tests prove that progress 0 is exactly the old scene and progress 1 exactly the new one, for every kind, at every corner and every noise extreme.

A new transition only needs a new key function. A star wipe, a diamond pattern or a spiral reuses the rest unchanged.

**Easing.** The director's clock runs linearly. The spec's easing curve (`in-out-cubic`, `smooth`, …) shapes it before it reaches the shader, which makes a wipe accelerate out of the old scene and settle into the new one.

**Noise for dissolves** (`core/noise`) is fractal value noise from a seeded RNG, normalised to cover the full 0..255 range. Two properties matter: the same seed always gives the same dissolve, and no stretch of the transition is "dead" while the front crosses values no pixel has.

### Chromatic aberration

Real lenses focus red, green and blue at slightly different points. In a shader that's three texture reads: red sampled a little outward from the centre, blue a little inward, green in place. The offset grows from 0 at the centre to `Strength` pixels at the corners (`postfx.Offset`). Samples are clamped to the image, so edge pixels smear instead of fetching transparency.

Games keep it near zero at rest and **spike it on events** such as hits, explosions, damage or teleports. The demo adds three terms:

- a tiny constant (0.6 px) for a "lens" feel;
- `5 px × sin(π·progress)` during a transition (`postfx.Bell`), strongest at the midpoint where the two images are most mixed and the eye is busiest;
- a **pulse** kicked by H that decays with a 0.12 s half-life. The decay is written as `value × 2^(−dt/halfLife)`, so it's frame-rate independent (25 small steps equal one big step, which a test checks) and it saturates at a maximum so mashing H can't blow out the screen.

## Software engineering concepts

- **One formula, two implementations, one contract.** Each effect exists twice: as Kage (GPU, `shaders/*.kage`) and as Go (`Mask.At`, `postfx.Offset`, `raster`). The Go version is the specification. It's unit-tested for endpoints, monotonicity, direction, roundness and glow placement. `shaders_test.go` parses the `var` declarations in every `.kage` file and checks they match `Mask.Uniforms()` exactly, by name and type (`float` → `float32`, `vecN` → `[]float32` of length N). Without that test, a renamed uniform compiles fine and silently renders black at runtime.
- **Functional core, imperative shell.** `core/` and `shaders/` use only the standard library. They know nothing about windows, GPUs or the clock. `game/` is a thin Ebitengine adapter: read keys, call `Director.Update(dt)`, upload `Mask.Uniforms()` and draw.
- **A small state machine with explicit time.** `transition.Director` is idle ⇄ transitioning and is driven only by the `dt` you pass in. It reports `Started`/`Finished` **events** so the game can react (swap music, unload the old scene) without polling. Requests made mid-transition go into a **single latest-wins slot**, so mashing "next" plays one clean transition and then heads to wherever the player ended up. Leftover time carries into the queued transition, so results don't depend on frame rate. A test runs the same input at 10 Hz and 20 Hz and compares the results.
- **Scenes as data.** A scene is a pure function `(t, w, h) → []Shape`. The Ebitengine layer draws the shapes with `vector`, and the CPU raster draws them pixel by pixel. Both renderers see the same picture, and the tests get real images to blend.
- **Injected randomness, stable layout.** The only RNG (dissolve noise) is a seeded `*rand.Rand` passed in. Scene layouts that need to look random (building heights, bubbles) use an integer hash of the index instead, so they need no RNG state at all.
- **Validation that reports everything.** `Spec.Validate` collects every problem with `errors.Join`. The director rejects NaN, infinite and negative `dt`. The CLI validates its flags and writes its PNG atomically through a temp file and a rename.
- **A headless visual check.** `cmd/fxsheet` renders the contact sheet with no GPU. It's how this README's image was made, and a test checks it's byte-for-byte reproducible.

**Trade-offs**

- *Kage can't be compiled without Ebitengine.* The contract test checks the interface (uniforms, images, entry point) but not the shader bodies. The bodies are kept short and commented as mirrors of the Go code. The surest check is running the game.
- *Two full scene renders per transition frame.* The simplest, most general approach, but it costs double the scene work for 1–2 s. Games with heavy scenes often snapshot the old scene once into a texture, freeze it, and only keep rendering the new one.
- *Separate shader per kind vs. one über-shader with a `Kind` uniform.* Separate shaders stay tiny and readable, and branch-free on the GPU. An über-shader would avoid one pipeline switch, which doesn't matter for one full-screen draw.
- *CPU reference rendering is slow* (float math per pixel). That's fine for 160×90 contact sheets and tests. It isn't meant for real-time use.
- *Nearest-pixel sampling in the CPU aberration* vs. the GPU's filtered sampling. The two can differ by a pixel at fractional offsets, which is invisible here but would matter for pixel-exact golden-image tests.

## Architecture

```mermaid
flowchart LR
  subgraph game [game/ - Ebitengine module]
    IN[keys] --> G[Game.Update]
    G --> DR[Game.Draw]
    DR -->|vector shapes| OFF[from / to offscreens]
    OFF -->|DrawRectShader + uniforms| COMP[composed]
    COMP -->|aberration.kage| SCR[screen]
  end
  subgraph core [core - pure Go, stdlib only]
    DIR[transition.Director<br/>idle ⇄ running, events]
    MASK[transition.Mask<br/>At + Uniforms]
    EASE[ease curves]
    FX[postfx: Offset, Bell, Pulse]
    NZ[noise: seeded fBm]
    SC[scene: shapes = f t]
    RAS[raster: CPU reference]
  end
  SH[shaders/*.kage<br/>embedded]
  G --> DIR
  DIR --> EASE
  DR --> MASK
  DR --> FX
  DR --> SC
  NZ --> OFF
  SH --> DR
  SHEET[cmd/fxsheet] --> RAS
  RAS --> MASK
  RAS --> FX
  RAS --> SC
  TEST[shaders_test] -. contract .-> SH
  TEST -.-> MASK
```

Per frame: **Update** reads keys → `Director.Request` / `Update(dt)` → `Pulse.Update(dt)`. **Draw** gets `Director.Frame()`. When a transition is running, it draws both scenes offscreen, builds a `Mask` from the eased progress and runs the kind's shader into `composed`. Then it runs the aberration pass to the screen with `base + pulse + bell(progress)`.

## Build, run, and test

Requires Go 1.22 or newer.

```bash
cd projects/043-screen-transitions-post-fx

# core, shaders contract, CPU renderer and CLI (standard library only)
go test ./...                              # 44 tests
go test -race ./...                        # the race detector needs cgo
go run ./cmd/fxsheet -out docs/fxsheet.png # regenerate the contact sheet
go run ./cmd/fxsheet -w 320 -h 180 -cols 7 -seed 7 -out big.png

# the interactive demo: a separate module so the core stays dependency-free
cd game
go mod tidy                                # fetches Ebitengine v2.8.x, writes go.sum
go run .                                   # optional: -seed N changes the dissolve pattern
```

On Linux, Ebitengine needs the usual X11 and OpenGL headers, for example `sudo apt install libc6-dev libgl1-mesa-dev libxcursor-dev libxi-dev libxinerama-dev libxrandr-dev libxxf86vm-dev libasound2-dev pkg-config`. macOS and Windows need nothing extra.

**Controls:** `1`–`4` choose fade / wipe / iris / dissolve · `E` cycle easing curve · `Space` or `→` next scene, `←` previous · `H` hit (aberration pulse) · `C` toggle aberration · `Esc` quit.

**Note on the build environment:** Ebitengine couldn't be downloaded where this project was generated (the Go checksum database was unreachable), so `game/` is a separate module with no `go.sum`. It was type-checked (`go vet` and `go build`) against stubs of exactly the Ebitengine API it uses: `NewShader`, `DrawRectShader`, `vector.DrawFilledRect/Circle`, `inpututil` and `ebitenutil.DebugPrint`. The root module has no dependencies, and everything that can be tested headlessly is tested there.

## Project structure

```
043-screen-transitions-post-fx/
├── go.mod                    # root module, no dependencies
├── core/
│   ├── ease/                 # easing curves, clamped, by name
│   ├── transition/
│   │   ├── kind.go           # fade, wipe, iris, dissolve
│   │   ├── spec.go           # Spec, DefaultSpec, Validate
│   │   ├── mask.go           # key + front + smoothstep; Uniforms for the shaders
│   │   └── director.go       # scene state machine, latest-wins queue, events
│   ├── postfx/               # aberration Offset, Bell, half-life Pulse
│   ├── noise/                # seeded fractal value noise → image.Gray
│   ├── scene/                # three procedural scenes as shape lists
│   └── raster/               # CPU reference: draw, composite, aberrate
├── shaders/
│   ├── fade.kage  wipe.kage  iris.kage  dissolve.kage  aberration.kage
│   ├── shaders.go            # go:embed + lookup by kind
│   └── shaders_test.go       # uniform contract between Go and Kage
├── cmd/fxsheet/              # headless contact-sheet renderer
├── docs/fxsheet.png          # generated by cmd/fxsheet
└── game/                     # separate module: Ebitengine window
    ├── go.mod
    ├── main.go               # flags, window
    └── game.go               # input, offscreens, shader passes, HUD
```

Go keeps tests next to the code they test (`*_test.go` in each package).

## Possible extensions

- **More key functions:** star wipe, diamond grid, clock wipe (`atan2` around the centre), venetian blinds. Each is one `case` in `Mask.At` plus a shader.
- **Snapshot the old scene:** render it once into a texture when the transition starts, and only keep rendering the new scene.
- **Cover/reveal transitions:** fade *through* a colour, so the scene swap happens while the screen is fully covered and loading can hide behind it.
- **More post FX in the same pass:** vignette, scanlines, film grain (seeded), screen shake via a `GeoM` offset driven by the same `Pulse`.
- **Golden-image tests on a GPU:** run the Ebitengine build headlessly in CI with a virtual display and compare against `fxsheet` output within a tolerance.
- **Hot-reload shaders:** watch `shaders/*.kage` and recompile with `ebiten.NewShader` on change, which makes tuning edges and glows much faster.
