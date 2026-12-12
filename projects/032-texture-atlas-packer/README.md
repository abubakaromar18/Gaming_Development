# 032 — Texture Atlas Packer

> A command-line tool that bin-packs a folder of sprites into texture atlas pages with the MaxRects algorithm, trims transparent margins, pads and extrudes edges for clean filtering, and writes a JSON manifest an engine can load. Standard-library Go only.

**Stack:** Go · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

`atlaspack` turns this:

```
sprites/
├── box_018.png      25×64 canvas, shape in the middle, transparent margins
├── cross_006.png
├── cross_008.png
└── … 120 files
```

into one or more PNG pages and an `atlas.json`:

```
$ atlaspack pack -in sprites -out out -extrude 1
packed 120 sprites into 1 page(s) with bl/maxside, occupancy 77.5%
  out/atlas-0.png  192×956
  out/atlas.json

$ atlaspack verify -in sprites -atlas out/atlas.json
ok: 120 sprites match out/atlas.json
```

```
┌──────────────────────────────────┐   "box_018": {
│ ▶▶▶▶   ▲▲▲   ✚✚✚   ◆◆◆          │     "page": 0,
│ ▶▶▶▶  ▲▲▲▲▲  ✚✚✚  ◆◆◆◆◆         │     "frame":   {"x":1,"y":257,"w":58,"h":24},
│ ✚✚✚  ◆◆◆   ●●●   ✚✚✚  ▮        │     "rotated": true,
│ ✚✚✚ ◆◆◆◆◆ ●●●●●  ✚✚✚  ▮        │     "trimmed": true,
│ ○○○   ▲▲▲  ⬭⬭⬭⬭  ▶▶▶  ▮        │     "spriteSourceSize": {"x":0,"y":5,"w":24,"h":58},
│ ○ ○  ▲▲▲▲▲ ⬭⬭⬭⬭  ▶▶▶▶ ◇        │     "sourceSize": {"w":25,"h":64}
└──────────────────────────────────┘   }
```

In `frame`, `x`/`y` is where the sprite's pixels start on the page (any extrusion ring sits just outside), and `w`/`h` is their on-page size, swapped when `rotated` is true. `spriteSourceSize` is where those pixels sat in the original canvas before trimming.

There is no art in the repo. `atlaspack gen` draws a reproducible set of anti-aliased shapes (circles, rings, diamonds, rounded boxes, triangles, crosses) from a seed, with random transparent margins so trimming has something to do.

Commands:

| Command | What it does |
|---|---|
| `gen` | Draw `-count` demo sprites from `-seed` into a folder |
| `pack` | Trim → pack → draw pages → write `NAME-N.png` + `NAME.json` |
| `compare` | Print pages, pixels and occupancy for all 5 heuristics × 6 sort orders, best first |
| `verify` | Read every sprite back off the atlas and compare it to its source, pixel for pixel |

## Gaming technique: texture atlases and MaxRects

**Why atlases.** A GPU draws a batch of triangles with one texture bound. If every sprite is its own texture, every sprite is its own draw call, and draw calls (plus the state changes between them) are what limit 2D renderers long before pixel fill does. Packing hundreds of sprites into one texture lets a sprite batcher draw a whole scene in a handful of calls. Atlases also cut per-texture memory overhead and load time. Unity's Sprite Atlas, Godot's AtlasTexture, libGDX's TexturePacker, Phaser's multi-atlas loader and every console 2D pipeline do this at build time.

**Bin packing is NP-hard,** so tools use greedy heuristics. The three classic families:

- *Shelf* packers fill rows left to right. They're simple and fast but waste everything above short sprites in a tall row.
- *Guillotine* packers split free space with one straight cut per placement. That's better, but a cut can split a hole that a later sprite needed whole.
- **MaxRects** (Jukka Jylänki, 2010) keeps every *maximal* free rectangle, even though they overlap. Placing a sprite carves every free rectangle it touches into up to four strips that each run the full width or height of the original. Any strip fully inside another free rectangle is pruned. No space is ever "cut away", which is why MaxRects is the default in most modern packers.

```
place A (20×10) in a 30×30 bin        free list afterwards (overlapping!)
┌────────────┬─────┐                  right column  (20,0) 10×30
│     A      │     │                  bottom band   (0,10) 30×20
├────────────┘     │
│                  │                  a guillotine packer would keep only one
│                  │                  of these as a full rectangle
└──────────────────┘
```

**Heuristics** decide which free rectangle a sprite goes into (`core/maxrects/heuristic.go`):

| Name | Rule | Character |
|---|---|---|
| `bssf` Best Short Side Fit | smallest leftover on the shorter side | solid all-rounder, leaves long thin offcuts that later sprites fill |
| `blsf` Best Long Side Fit | smallest leftover on the longer side | |
| `baf` Best Area Fit | smallest free rectangle that fits | |
| `bl` Bottom-Left | lowest bottom edge, then leftmost | Tetris-like, keeps content compact toward one corner |
| `cp` Contact Point | most perimeter touching walls and placed sprites | often tightest; O(n) per candidate, so slowest |

Feeding order matters as much as the heuristic, since online packing is greedy. Big, awkward sprites should go first and small ones fill gaps. `compare` on the demo set (1024² max page, no extrusion):

```
heuristic       sort  pages  pixels  occupancy
       bl    maxside      1  163776      86.8%
     bssf    maxside      1  163840      86.8%
       cp       area      1  163840      86.8%
      ...
      baf       none      1  178176      79.8%
     blsf       none      1  180224      78.9%
```

No single combination wins on every sprite set, and packing is cheap next to the texture memory it saves, so `pack` tries all 30 by default and keeps the one with the fewest pages, then the fewest pixels (`atlas.PackBest`). Pass `-heuristic` and `-sort` together to pin one.

**Finding the page size.** Cropping a 1024² bin to its content isn't enough. The packer spreads sprites over the whole bin, so the demo set crops to a 1024×166 strip. With `Tight` on (the default), the last page is repacked against candidate widths, and for each width a binary search finds the smallest height that still holds everything on one page. Only the last page is searched, because earlier pages are full by construction.

**The details that make an atlas usable in a game:**

- **Trimming** cuts each sprite's transparent margins (`raster.Trim`) and records the offset in `spriteSourceSize`. The engine adds that offset when drawing, so pivots and animation frames stay aligned. On the demo set, trimming takes the atlas from 221,184 px to 163,776 px (−26%).
- **Padding** leaves gaps between sprites. Bilinear filtering and mipmaps sample neighbouring texels, so without a gap a sprite's edge picks up a neighbour's colour ("bleeding").
- **Extrusion** repeats each sprite's edge pixels outward. Padding alone stops bleeding from neighbours, but the edge still blends with transparent padding, and tiles show seams. Extrusion makes the sample outside the edge the sprite's own colour. Here it falls out of the blit: every destination pixel maps back into the source with its coordinates *clamped*, and the clamp is the extrusion.
- **Rotation** stores a sprite turned 90° clockwise when that packs better. The manifest's `rotated` flag tells the engine to swap its UVs back.
- **Power-of-two pages** (`-pot`) round page sizes up for older GPUs, some compression formats and full mip chains.
- **Multiple pages** are opened when one page isn't enough. Later sprites still backfill holes on earlier pages, and every frame records its `page`.

## Software engineering concepts

- **Layered pipeline with a pure core.** `core/maxrects` knows rectangles. `core/atlas` knows sprites, padding and pages but not pixels. `core/raster` knows pixels but not packing. `core/pipeline` wires them into `Build` and `Verify` over in-memory images. Only `internal/fsio` and `cmd/atlaspack` touch the file system. Every layer can be tested alone, and the whole tool can be tested end to end without disk I/O.
- **Invariant-based property testing.** `checkInvariants` runs after every insert of 400 random rectangles for every heuristic, with and without rotation. It checks that placed rectangles are disjoint and in bounds, that free rectangles never overlap placed ones, and that no free rectangle contains another. A separate test proves that a rejected insert really had no free rectangle big enough, so the packer never misses a legal spot. `checkLayout` does the same one level up for padding, borders and page limits.
- **Round-trip verification as a feature.** `Verify` extracts every sprite back off its page (undoing rotation) and compares it to the source. The CLI exposes it as `atlaspack verify`, so a build pipeline can check an atlas is current. The tests use the same function, so "draw" and "extract" can't silently drift apart.
- **An algorithmic optimization backed by a proof.** The textbook prune compares every pair of free rectangles: O(n²) per insert. `pruneInto` only checks the *new* strips, because old free rectangles were already mutually non-contained, and a new strip lies inside a free rectangle that contained no old one. The property test enforces the invariant this relies on.
- **Determinism.** Sorting breaks ties by name, MaxRects breaks score ties by first candidate, `PackBest` keeps the earliest of equal trials, Go's JSON encoder sorts map keys, and the demo sprites come from an injected seeded `*rand.Rand`. A test packs the same input twice and compares the output bytes. Reproducible atlases matter because they're committed to game repos and diffed.
- **Validation that reports everything.** `Options.Validate`, sprite validation and `Manifest.Validate` collect every problem with `errors.Join` instead of stopping at the first. `TooLargeError` is a typed error that names the sprite and the space it needed. The CLI exits 2 for usage errors and 1 for runtime errors.
- **Defensive I/O.** Files are written to a temp file and renamed into place. The manifest is written last, so a crash never leaves it pointing at missing pages. `ReadAtlas` refuses page paths that are absolute or contain `..`, and `Decode` rejects unknown JSON fields.
- **Time and randomness:** this is an offline build tool, so there's no frame `dt`. The only randomness (demo sprite generation) is injected as a seeded RNG.

**Trade-offs**

- *Online sorted packing vs. global best-fit.* Jylänki also describes picking, at every step, the best sprite *and* position over all remaining sprites. It packs a little tighter but costs O(n²) placements. Trying 30 sorted orders gets most of that benefit and stays fast: 120 sprites, all 30 trials with tight-page search, ~0.6 s.
- *Contact Point is slow.* It scans every placed rectangle per candidate: ~80 µs per insert at 500 sprites against ~4 µs for BSSF. Fine for an offline tool. A spatial index over placed edges would fix it for runtime atlases.
- *Tight search only on the last page,* and over 16 widths rather than every width. It's a heuristic: a page-by-page global search could save a little more area for much more time.
- *`image.Image.At` per pixel* is simple and works for every PNG colour model, but it's slower than copying `Pix` rows. Atlas builds are dominated by PNG compression anyway.
- *Occupancy counts stored rectangles,* not visible pixels. With `-no-trim` it looks higher because transparent margins count as "used". Compare page pixels instead.

## Architecture

```mermaid
flowchart LR
  subgraph cmd [cmd/atlaspack]
    CLI[gen / pack / compare / verify]
  end
  subgraph internal
    FS[fsio: load PNGs, atomic writes]
    GEN[spritegen: seeded shapes]
  end
  subgraph core [core: pure, no file I/O]
    PIPE[pipeline: Build, Verify, Measure]
    RAS[raster: Trim, Draw + extrude/rotate, Extract, Compare]
    ATL[atlas: padding, pages, sort orders, PackBest, tight search]
    MR[maxrects: Bin, heuristics, split + prune]
    MAN[manifest: JSON schema + validation]
  end
  CLI --> FS
  CLI --> GEN
  CLI --> PIPE
  FS --> MAN
  PIPE --> RAS
  PIPE --> ATL
  PIPE --> MAN
  ATL --> MR
```

`Build`: **Measure** (trim each image) → **Pack** sizes into pages (or `PackBest`) → **Draw** each sprite onto its page → **Manifest** describing pages and frames → validate. The CLI then writes the pages and manifest.

## Build, run, and test

Requires Go 1.22 or newer. Only the standard library is used.

```bash
cd projects/032-texture-atlas-packer

# generate demo sprites, pack them, check the result
go run ./cmd/atlaspack gen -out sprites -count 120 -seed 7
go run ./cmd/atlaspack pack -in sprites -out out -extrude 1
go run ./cmd/atlaspack verify -in sprites -atlas out/atlas.json

# compare every heuristic × sort order on a 512² page
go run ./cmd/atlaspack compare -in sprites -width 512 -height 512

# pin a strategy, force power-of-two pages, smaller max size → several pages
go run ./cmd/atlaspack pack -in sprites -out out -heuristic cp -sort area -pot -width 256 -height 256

# all flags
go run ./cmd/atlaspack pack -h

# test (the race detector needs cgo; drop -race if it isn't available)
go test -race ./...

# benchmark MaxRects inserts per heuristic
go test -run '^$' -bench Insert ./core/maxrects
```

`pack` flags: `-width/-height` max page size (1024), `-padding` (2), `-border` (0), `-extrude` (0), `-pot`, `-no-rotate`, `-no-trim`, `-alpha N` (trim threshold), `-no-tight`, `-heuristic`/`-sort` (`auto`), `-name` (atlas).

Benchmark on the build machine (random 4–63 px rectangles into a 2048² bin, rotation on):

```
BenchmarkInsert/n=500/bssf     3.9 µs/rect
BenchmarkInsert/n=500/bl       5.2 µs/rect
BenchmarkInsert/n=500/cp      80.4 µs/rect
BenchmarkInsert/n=2000/bssf   11.1 µs/rect
BenchmarkInsert/n=2000/cp    264.8 µs/rect
```

The stress test packs 20,000 random 4–16 px rectangles into a 1024² bin and requires at least 85% occupancy, so a regression in splitting or pruning shows up as a failing test, not just a worse atlas.

## Project structure

```
032-texture-atlas-packer/
├── go.mod
├── cmd/atlaspack/           # CLI: flags, subcommands, exit codes
│   ├── main.go
│   └── main_test.go         # gen → pack → verify end to end, reproducibility
├── core/
│   ├── maxrects/            # the bin packer
│   │   ├── rect.go
│   │   ├── heuristic.go     # bssf, blsf, baf, bl, cp
│   │   ├── bin.go           # Insert, split, prune
│   │   ├── bin_test.go
│   │   └── property_test.go # invariants, stress test, benchmarks
│   ├── atlas/               # sprites → pages
│   │   ├── options.go       # Options, SortOrder, validation
│   │   ├── pack.go          # padding/extrude, multi-page, tight last page
│   │   ├── best.go          # Compare, PackBest
│   │   └── pack_test.go
│   ├── raster/              # Trim, Draw (rotate + extrude), Extract, Compare
│   ├── manifest/            # JSON format, Encode/Decode/Validate
│   └── pipeline/            # Build and Verify over in-memory images
└── internal/
    ├── fsio/                # load sprite folders, write/read atlases atomically
    └── spritegen/           # seeded procedural demo sprites
```

## Possible extensions

- **Global best-fit mode:** pick the best sprite *and* position each step, and compare its occupancy and time against sorted online packing.
- **Duplicate detection:** hash trimmed pixels and alias identical sprites (common in animations with held frames) to one frame.
- **Polygon/mesh trimming:** emit a tight convex hull per sprite so the engine draws fewer transparent pixels, as Unity's "tight" sprite mode does.
- **Incremental runtime atlas:** keep a live `maxrects.Bin` per page and add glyphs or streamed sprites at runtime, with an LRU to evict.
- **Animation metadata:** group `hero/run_01…08` into named animations with frame durations, feeding project 031's sprite sheet animator.
- **Engine importers:** small loaders for Ebitengine (project 005/014's stack) and a Canvas renderer that draw sprites from the manifest, including rotated frames.
