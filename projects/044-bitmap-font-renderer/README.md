# 044 — Bitmap Font Renderer

> A BMFont loader and text layout engine with kerning, word wrap, mixed-scale lines and inline rich-text tags (`[color]`, `[wave]`, `[shake]`, `[pause]`, …), drawn by a typewriter dialogue box in SDL2.

**Stack:** C++ + SDL2 · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A small text stack of the kind every 2D game ends up writing:

- **`parseBmFont`** reads AngelCode BMFont `.fnt` text files, the format exported by BMFont, Hiero, ShoeBox, msdf-bmfont and others, with line-numbered errors.
- **`parseRichText`** turns `Bring [color=#ff6060]three red gems[/color][pause=0.4]` into styled characters. It never throws: bad markup shows up on screen as text and is listed as a diagnostic.
- **`layoutText`** applies kerning, greedy word wrap, alignment and per-line baselines for mixed scales, and outputs glyph quads.
- **`applyEffects`** and **`Typewriter`** animate those quads as pure functions of time.
- **`generatePixelFont`** draws its own proportional 5×7 pixel font, packs the atlas and derives over 1,100 kerning pairs from the glyph shapes, so no third-party font asset is needed.

The SDL2 demo shows three scenes in a dialogue box: an RPG conversation with a typewriter reveal, a kerning showcase and a "level up" page with rainbow text and fallback glyphs.

```
 ┌──────────────────────────────────────────────────────────────────────────┐
 │ Old Wizard: Welcome, traveller… The Crystal Caves lie beyond the river.  │
 │ (gold)                              (cyan, wave)                         │
 │ Bring me three red gems and I'll forge you a blade worthy of a hero.     │
 │          (red)                                                           │
 │ Hurry! The bridge won't hold much longer — I can h▌    (typewriter)      │
 │ (shake)                                                                  │
 └──────────────────────────────────────────────────────────────────────────┘
 title: scene 1 | wrap=856 align=left kerning=on | lines=3 glyphs=169 missing=0 | draw calls=2
```

(The style notes under each line are only for this sketch; in the demo, those words are drawn in that color or with that effect.)

## Gaming technique

**Bitmap fonts** store every glyph as a pre-rendered image in a texture atlas, plus a table of metrics. Drawing text is then just drawing textured quads, so it's as fast as sprites, batches into one draw call per atlas page, looks identical on every platform, and lets artists hand-draw pixel fonts. Most 2D games and many 3D HUDs use them; signed-distance-field fonts are the same idea with a cleverer atlas.

How the pieces work, and where they live in this code:

| Piece | How it works | Code |
|---|---|---|
| **Glyph metrics** | Each glyph has a source rect in the atlas, an `xoffset`/`yoffset` from the pen to the quad's corner, and an `xadvance` that moves the pen. `base` is the distance from the top of a line to the baseline. | `BmFont.hpp` |
| **Kerning** | A lookup of `(left, right) → adjustment` added between specific pairs, e.g. "To" moves the `o` under the `T`'s arm. Without it, proportional text looks spaced out. | `Font::kerningFor`, `TextLayout.cpp` |
| **Word wrap** | Greedy breaking: add words while they fit. The spaces at a break are dropped, so wrapped lines stay flush. A single word wider than the box breaks between characters, and `\n` always breaks. | `LineBreaker` |
| **Mixed scales** | A `[scale=2]` word makes its line taller. Every glyph is placed relative to the line's shared baseline (`baseline − base·scale + yoffset·scale`), so small and large letters sit on the same line. | `layoutText` |
| **Rich text** | BBCode-style tags parsed with a style stack. Closing an outer tag implicitly closes inner ones, like HTML. `[pause]` stores a delay on the next character for the typewriter. | `RichText.cpp` |
| **Typewriter** | Each visible character has a reveal time (`1/cps` plus pauses; spaces are free). `visibleCount` is a binary search, and each glyph fades in over 60 ms instead of popping in. | `Typewriter` |
| **Effects** | Wave is a travelling sine (`sin(2πft − k·i)`). Shake hashes `(seed, glyph, time step)` into an offset, so it's random-looking but repeatable. Rainbow walks the hue along the text. | `applyEffects` |
| **Auto-kerning** | For each pair, find the smallest ink gap across the same and adjacent rows, then pull the pair in by up to one pixel while keeping at least one empty column. Pairs that never face each other (like `'` and `.`) are left alone. | `PixelFont.cpp` |

Shipped examples: dialogue boxes with per-character reveal and shaking or wavy words (Undertale, Celeste, Shovel Knight, Paper Mario). BMFont-format loaders are built into libGDX, Phaser, Cocos2d-x, MonoGame.Extended and Godot's font importer.

## Software engineering concepts

- **Parse, don't validate, at the boundary.** `parseBmFont` turns untrusted text into a `Font` whose invariants hold: every glyph lies inside its page, page ids exist, counts match. If it can't, it throws `BmFontParseError` with a line number. Layout code never re-checks those invariants.
- **Two error philosophies, on purpose.** A broken font file is a build or asset bug, so it throws and fails loudly. A typo in a dialogue line is content, so the markup parser never throws: it renders the bad tag as text and reports a `Diagnostic` with a byte offset, which tools can show next to the line. Crashing a game over `[blink]` would be the wrong trade.
- **Data-oriented pipeline:** `markup → StyledChar[] → PlacedGlyph[] → animated PlacedGlyph[] → vertices`. Each stage is a plain function over plain arrays, so each can be tested on its own. Layout only reruns when the text or the options change. Effects run every frame on a copy.
- **Pure core, thin platform.** `src/core` has no SDL, clock or file I/O. Time comes in as `dt`/`time` and randomness as a seed. The core sees the font only as metrics, and the platform layer maps page names to textures. The same core would sit under OpenGL, a terminal or a game engine.
- **Stateless, deterministic effects.** `applyEffects(glyphs, time, params)` keeps no state, so pausing, rewinding a cutscene or recording a replay shows the same frame. A stream RNG would need per-glyph state for that. Hashing gives it for free.
- **Batching.** `SdlTextRenderer` builds one vertex array per atlas page and draws it with one `SDL_RenderGeometry` call: 2 calls per frame here (shadow pass, then text), however much text is on screen.
- **Round-trip and property tests.** `serialize → parse` must reproduce the font byte for byte. Randomized layouts (300 seeded cases) must never exceed the wrap width. Every one of the 1,100+ kerning pairs is checked by an independent brute-force test to make sure no two ink pixels touch.
- **Trade-offs:**
  - Greedy wrap is O(n) and predictable but can leave ragged right edges. Knuth–Plass optimal breaking gives better paragraphs at much higher cost and is rarely worth it in games.
  - Only the BMFont *text* format is supported. The binary format is faster to load, and XML is more common in some tools. Text is the easiest to diff and debug.
  - Only basic shaping: no ligatures, bidirectional text or combining marks. Arabic, Devanagari and similar scripts need HarfBuzz-style shaping. Bitmap fonts in games mostly cover Latin, Cyrillic, Greek or fixed-width CJK, where per-code-point glyphs are enough.
  - Kerning applies only between glyphs of the same scale. Kerning across scales is rarely noticeable and would need its own rules.
  - Glyph positions are snapped to whole pixels when drawn. That keeps pixel fonts crisp, but sub-pixel motion becomes 1-px steps.

## Architecture

```mermaid
flowchart LR
  subgraph core["src/core (pure C++20)"]
    PF[PixelFont<br/>glyph table → atlas + auto-kerning] -->|serialize| FNT[(.fnt text)]
    FNT -->|parseBmFont| F[Font<br/>metrics, glyphs, kerning]
    M[markup string] -->|parseRichText| SC["StyledChar[]<br/>+ diagnostics"]
    F --> L[layoutText<br/>kerning · wrap · align · baselines]
    SC --> L
    L --> PG["PlacedGlyph[]"]
    PG -->|time, seed| FX[applyEffects]
    SC --> TW[Typewriter<br/>dt → reveal + fade]
  end
  subgraph platform["src/platform (SDL2)"]
    MAIN[main.cpp<br/>window · input · clock] --> TR[SdlTextRenderer<br/>1 RenderGeometry per page]
  end
  FX --> TR
  TW --> TR
  PF -. atlas pixels .-> TR
```

## Build, run, and test

Requires CMake 3.20+, a C++20 compiler (GCC 11+, Clang 14+, MSVC 19.30+) and SDL2 ≥ 2.0.18 for the demo (it uses `SDL_RenderGeometry`). Catch2 v3 is used if installed, otherwise fetched automatically.

```bash
# dependencies: Debian/Ubuntu (macOS: brew install sdl2 catch2)
sudo apt install cmake g++ libsdl2-dev catch2

cmake -S . -B build
cmake --build build -j

./build/bitmap_font_demo                          # interactive, procedural pixel font
./build/bitmap_font_demo --scale 3 --scene 2      # bigger font, kerning showcase
./build/bitmap_font_demo --frames 600 --screenshot shot.bmp   # scripted run, prints stats

./build/font_export out/                          # writes out/pixel5x7.fnt + out/pixel5x7_0.bmp
./build/bitmap_font_demo --font out/pixel5x7.fnt  # load any BMFont .fnt with BMP pages

ctest --test-dir build --output-on-failure        # 47 tests (Catch2)
```

If SDL2 isn't found, CMake prints a warning and still builds the core, `font_export` and the tests. `-DBMFONT_BUILD_DEMO=OFF` skips the demo explicitly.

**Demo keys:** `1`–`3` scene · `Space` skip / replay the typewriter · `←`/`→` wrap width · `A` alignment · `K` kerning on/off · `D` debug boxes (line boxes, baselines, wrap margin) · `S` drop shadow · `Esc` quit.

**Loading your own fonts:** export from BMFont (or Hiero) with *text* descriptor output and pages saved as 32-bit BMP. Core SDL2 can't decode PNG. Pages without an alpha channel use their red channel as coverage, which suits white-on-black exports.

All 47 tests passed here. The demo was built and run headlessly under Xvfb in both accelerated and software modes, including loading the exported `.fnt`/`.bmp` pair from disk. Every scene draws in 2 calls. Scene 3 reports 2 missing glyphs (the `→` arrows) as intended.

## Project structure

```
044-bitmap-font-renderer/
├── CMakeLists.txt
├── src/
│   ├── core/                         # no SDL, no clock, no file I/O
│   │   ├── BmFont.{hpp,cpp}          # Font, Glyph, .fnt text parser + serializer
│   │   ├── Utf8.{hpp,cpp}            # decoder with offsets and U+FFFD recovery
│   │   ├── Color.{hpp,cpp}           # hex / named colors, HSV
│   │   ├── RichText.{hpp,cpp}        # tag parser with a style stack and diagnostics
│   │   ├── TextLayout.{hpp,cpp}      # kerning, greedy wrap, alignment, baselines
│   │   ├── TextEffects.{hpp,cpp}     # wave / shake / rainbow, Typewriter
│   │   ├── PixelFont.{hpp,cpp}       # glyph table, shelf packer, auto-kerning
│   │   └── Image.{hpp,cpp}           # RGBA image + 32-bit BMP encoder
│   └── platform/
│       ├── SdlTextRenderer.{hpp,cpp} # page textures, batched RenderGeometry, shadow pass
│       └── main.cpp                  # window, input, scenes, scripted/screenshot mode
├── tools/
│   └── font_export.cpp               # writes the pixel font as .fnt + .bmp
└── tests/
    ├── TestFont.hpp                  # synthetic font with round numbers
    ├── test_utf8_color.cpp
    ├── test_bmfont_parser.cpp
    ├── test_rich_text.cpp
    ├── test_text_layout.cpp          # incl. 300 randomized wrap cases
    ├── test_text_effects.cpp
    └── test_pixel_font.cpp           # incl. brute-force kerning collision check
```

## Possible extensions

- **Signed-distance-field atlases** (msdf-bmfont writes the same `.fnt` format) with a shader, for text that stays sharp at any scale, plus outlines and glows.
- **Binary and XML BMFont formats** behind the same `Font` type, picked by sniffing the first bytes.
- **Glyph cache for huge character sets:** rasterize CJK glyphs into atlas pages on demand with LRU eviction instead of baking every code point.
- **Better line breaking:** Unicode line-break rules (UAX #14), hyphenation, and Knuth–Plass for book-like paragraphs.
- **More tags:** `[img=coin]` inline sprites that take part in layout, `[speed=2]` typewriter speed, `[link]` hit regions for clickable text.
- **Pagination:** split a long layout into box-sized pages with a "▼ more" prompt, the other half of every RPG dialogue system.
- **Localization pipeline:** load strings from a table and run `parseRichText` over all of them at build time, failing CI on any diagnostic.
