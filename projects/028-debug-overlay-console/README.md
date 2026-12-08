# 028 — Debug Overlay & Console

> A Quake-style drop-down console with typed, cheat-protected cvars, aliases, tab completion and history, plus a live HUD, watch panel, and frame-time graph that shows the one long frame an FPS counter hides.

**Stack:** C++20 + raylib · **Level:** Intermediate · **Track:** Foundations

## What it is

A small physics toy (hundreds of bouncing balls) wrapped in the debug tooling every engine ships with internally. Press **`** and a console slides down. From there you can change any tunable while the game runs, pause and single-step the simulation, stall a frame on purpose to watch the graph react, and save your settings to a config file.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ sim_timescale is cheat-protected; set sv_cheats 1 first                      │
│ > sv_cheats 1; sim_timescale 2                                               │
│ sv_cheats = 1                                                                │
│ sim_timescale = 2                                                            │
│ > cvarlist sim                                                               │
│   A   sim_gravity       = 600                                                │
│   A   sim_max_balls     = 5000                                               │
│   -   sim_paused        = 0                                                  │
│  *C   sim_timescale     = 2                  sim.balls        390 / 5000     │
│ > c<TAB>                                     sim.ticks        1804           │
│ clear  clearballs  cmdlist  cvarlist         sim.steps/frame  3              │
│ ] c▌                                         sim.dropped      20             │
╞══════════════════════════════════════════════════════════════════════════════╡
│        ●     ●        ●   ●         ●              ●        ●     ●          │
│ ┌ frame time (last 240)  6 over budget ──┐                                   │
│ │             │      33.3 ms ────────────│     ●  ●   ●●  ●  ● ●   ●         │
│ │ ▁▂▁▂▁▂▁▂▁▂▁▂█▂▁▂▁▂▁▂▁ 16.7 ms ─────────│  ●●●●●●●●●●●●●●●●●●●●●●●●●●●●●   │
│ └────────────────────────────────────────┘                                   │
└──────────────────────────────────────────────────────────────────────────────┘
```

Top left is the HUD: FPS, the last frame time, and average / p99 / max over the graph window. Top right is the watch panel. Bottom left is the frame-time graph: one bar per frame, green within budget, yellow up to twice the budget, red beyond it.

**Controls:** **`** toggles the console. **F1/F2/F3** toggle HUD/graph/watches, **P** pauses, **N** single-steps. These keys are bindings that run console commands, so every change shows up in the log. In the console you get **Tab** completion, **↑/↓** history, **←/→/Home/End** editing, **Ctrl+Backspace** to delete a word, **PgUp/PgDn** or the mouse wheel to scroll, **Ctrl+L** to clear, and **Esc** to close.

Things to try:

```
help                         cmdlist                    cvarlist r_
spawn 500                    sim_gravity -300           sim_restitution 1
sim_paused 1; step 10        sv_cheats 1; sim_timescale 0.25
hitch 120                    stats                      r_graph_budget_fps 144
alias rain "spawn 200; sim_gravity 900"                 rain
writeconfig                  exec debugcon.cfg          screenshot
```

## Gaming technique

**Console variables (cvars).** Every tunable in the game is a named, typed variable with a default, an optional range, and flags. Quake introduced the idea. Source, id Tech, and Unreal (`IConsoleVariable`) still build on it. Designers can tune gravity while playing instead of waiting on a rebuild. QA can reproduce a bug by pasting a line. Shipped games read the same variables from config files. The flags carry real policy:

- **Cheat** cvars refuse changes unless `sv_cheats 1`, and they snap back to their defaults when cheats are turned off. That's how Source games keep `host_timescale` out of competitive play.
- **ReadOnly** cvars, such as `version`, can be read from the console but only code can change them.
- **Archive** cvars are persisted. `writeconfig` writes only the archived cvars that differ from their defaults, as plain console lines, so loading a config is just running it with `exec`.

**The console** is a tiny interpreter with a Quake-compatible grammar: `;` separates statements, quotes group words, and `//` starts a comment. A name resolves to an alias, then a command, then a cvar. Aliases are macros (`alias rain "spawn 200; sim_gravity 900"`), and the console caps how deep they can expand so `alias a a` can't hang the game. Key bindings are just console lines too. There is one way to change the game, and it gets logged.

**Frame-time graph and percentiles.** Profile in milliseconds, not FPS. FPS isn't linear: going from 60 to 50 FPS costs 3.3 ms, while going from 30 to 20 costs 16.7 ms. And players feel hitches, not averages. A test in this project reproduces the classic case: 99 frames at 16.7 ms and one at 100 ms average out to about 17.5 ms, which looks fine, but the max and the graph show the spike. The graph draws lines at 1× and 2× the frame budget and only rescales in whole budget multiples, so the reference lines don't move every time a frame runs long. Type `hitch 80` to watch a red bar scroll across.

**Watches** are immediate-mode debug values. Any system calls `watch("sim.energy", ...)` during its update and the panel shows it. Nothing needs registering. Keys that stop being posted turn grey and then expire. The panel also shows `sim.dropped`, the fixed-step ticks thrown away by the spiral-of-death guard after a hitch.

**Pause and single-step** with a fixed-timestep simulation (`sim_paused 1; step 3`) lets you advance exactly three ticks, which is how you debug a collision that only goes wrong for one frame.

## Software engineering concepts

- **Separation of core and platform.** `src/core` (tokenizer, cvars, console, line editor, frame stats, watches, simulation) doesn't include raylib, doesn't read the clock, and doesn't do file I/O. `src/platform` maps keys to `LineEditor` calls, draws state, and implements the commands that touch the OS (`exec`, `writeconfig`, `screenshot`). That split is why there are 74 headless tests.
- **Interpreter pipeline.** `tokenize` (lexing) → `Console::runStatement` (name resolution: alias → command → cvar) → handler. The tokenizer is a pure function with an explicit error result, so a malformed line runs nothing rather than half of it.
- **Typed values with `std::variant`.** `CVarValue = variant<bool, int, float, string>`. Parsing uses `std::from_chars` and rejects trailing garbage (`"90.5"` isn't an int), NaN, and infinity. Ranges clamp the value and report `Clamped` instead of silently accepting it. Results are `SetResult{status, message}` values rather than exceptions, because a typo in the console is expected input, not an exceptional event. Exceptions are reserved for programmer errors at registration time (duplicate names, invalid ranges).
- **Observer pattern.** `onChange` listeners implement `sv_cheats` (they flip the registry's cheat gate) and `sim_paused` (they clear the time accumulator). A listener fires only on a real change, never on a same-value set.
- **Cached handles for hot paths.** `DebugGame` resolves `const CVar*` handles once at startup. `std::map` node stability keeps them valid, so reading `sim_gravity` every tick is a pointer dereference, not a string lookup.
- **Command pattern with policy at the edge.** `CommandSpec` declares the argument count and usage text. The console enforces them, so handlers only validate meaning.
- **One-shot requests across the boundary.** `hitch` and `quit` set flags the platform consumes (`takeRequestedHitchMs`). The core never sleeps or exits by itself.
- **Bounded memory.** The log, history, and frame window are fixed-capacity ring buffers or deques. `FrameStats` keeps an O(1) running sum and rebuilds it once per lap so floating-point drift can't accumulate. A test pushes a million samples to check it.
- **Trade-offs**
  - *Strings everywhere* are slower and less type-safe than reflection-driven tweak UIs (ImGui sliders, Unreal's details panel), but they work over a network, from a config file, from a key binding, and from a bug report. Engines usually provide both on top of the same variables.
  - *Global-ish registry vs. explicit injection:* engines often use static `CVar foo("foo", ...)` self-registration. Here the registry is an object passed around. That's more ceremony, but nothing depends on static-initialization order, and every test gets a fresh registry.
  - *Nearest-rank percentile* sorts a copy of 240 samples (`nth_element`) once per frame. That's trivial at this size. A larger window would want a histogram or a running quantile estimator.
  - *ASCII-only input:* a debug console doesn't need UTF-8 editing, and byte cursors keep `LineEditor` simple.

## Architecture

```mermaid
flowchart LR
  subgraph platform [src/platform - raylib]
    Keys[Keyboard] --> CI[ConsoleInput]
    Main[main loop] --> Render[OverlayRenderer]
    Main --> PC["exec / writeconfig / screenshot"]
  end
  subgraph core [src/core - pure C++20]
    CI --> LE[LineEditor]
    CI --> Con[Console]
    LE -. completion .-> Con
    Con --> Tok[tokenize]
    Con --> Reg[CVarRegistry]
    Con --> Cmds[Builtins + game commands]
    Game[DebugGame] --> Reg
    Game --> Sim[BallSim]
    Game --> FS[FrameStats]
    Game --> WB[WatchBoard]
    Game --> Rng[Seeded Rng]
  end
  Main -- "update(dt), recordFrameTime(dt)" --> Game
  Render -- reads --> Game
  PC --> Con
```

## Build, run, and test

Requires CMake 3.20+ and a C++20 compiler (GCC 13+, Clang 17+, MSVC 19.36+; `<format>` is used). raylib 5.0 is needed only for the demo executable. Catch2 v3 is found locally or fetched automatically.

```bash
# dependencies (Debian/Ubuntu); macOS: brew install raylib catch2
sudo apt install cmake g++ catch2
# raylib isn't packaged on Ubuntu: let CMake build it from source instead
sudo apt install libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev

cmake -S . -B build -DDEBUGCON_FETCH_RAYLIB=ON   # omit the flag if raylib is installed
cmake --build build -j

./build/debug_console_demo                      # play; auto-runs debugcon.cfg if present
./build/debug_console_demo --seed 42 --config my.cfg

ctest --test-dir build --output-on-failure      # 74 tests (Catch2)
```

If raylib isn't available, CMake prints a warning and still builds the core library and tests (`-DDEBUGCON_BUILD_GAME=OFF` skips the demo explicitly).

The tests and the raylib demo were built and run here. The demo was driven headlessly under Xvfb: typing into the console, Tab completion, cheat gating, aliases, a `hitch` spike in the graph, and a `writeconfig` → `exec` round trip all worked.

## Project structure

```
028-debug-overlay-console/
├── CMakeLists.txt
├── src/
│   ├── core/
│   │   ├── Tokenizer.*      # Quake-style lexer: ; quotes escapes // comments
│   │   ├── CVar.*           # typed cvars, flags, ranges, listeners, archive
│   │   ├── Console.*        # interpreter: aliases, commands, cvars, bounded log
│   │   ├── Builtins.*       # help cmdlist cvarlist set get reset toggle echo clear alias unalias, sv_cheats
│   │   ├── LineEditor.*     # cursor editing, history with draft, tab completion
│   │   ├── FrameStats.*     # ring buffer, avg/min/max/percentile, graph scale
│   │   ├── WatchBoard.*     # immediate-mode debug values with expiry
│   │   ├── BallSim.*        # the demo world
│   │   ├── DebugGame.*      # composition root: cvars, commands, fixed step, pause/step
│   │   └── Rng.hpp          # SplitMix64
│   └── platform/
│       ├── main.cpp         # window, bindings, exec/writeconfig/screenshot, loop
│       ├── ConsoleInput.*   # raylib keys -> LineEditor/Console, slide + scroll state
│       └── OverlayRenderer.*# world, HUD, watches, frame graph, console drawer
└── tests/                   # Catch2: tokenizer, cvar, console, line editor,
                             # frame stats, watch board, debug game
```

## Possible extensions

- `bind <key> "<command>"` loaded from the config, replacing the hard-coded binding table
- Argument-aware completion: complete cvar names after `set`/`toggle`/`help`, and file names after `exec`
- Hierarchical CPU profiler zones (`PROFILE_SCOPE("physics")`) drawn as a stacked frame graph or flame chart
- Remote console over a localhost TCP socket, so cvars can be changed from a second machine or a script
- Cvar change history with `undo`, built on the observer hooks
- Render the overlay with Dear ImGui (rlImGui) and generate sliders from cvar ranges automatically
