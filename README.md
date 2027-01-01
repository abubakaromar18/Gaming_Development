# 🎮 Gaming Development

**365 game development projects in 365 days.** Each project is a small, complete, tested codebase that demonstrates one major game feature or technique, such as fixed-timestep loops, rollback netcode, or wave function collapse. Each one also applies the software engineering practices behind it: clean architecture, design patterns, automated tests, and documented trade-offs.

## How the repo is organized

```
gaming_development/
├── README.md            ← you are here (overview + index of built projects)
├── PROJECTS.md          ← the full 365-day roadmap, checked off as projects ship
├── CONVENTIONS.md       ← the rules every project follows
├── templates/
│   └── PROJECT_README.md← README skeleton used by every project
└── projects/
    ├── 001-fixed-timestep-pong/
    ├── 002-input-action-mapping/
    └── ...              ← one self-contained folder per day: NNN-kebab-title/
```

Every project folder is self-contained. It has its own build files, source, tests, and a README that explains the **gaming technique**, the **software engineering concepts**, the design trade-offs, and how to run it.

## The 12 tracks

| # | Track | Days | Focus |
|---|-------|------|-------|
| 01 | Foundations | 001–030 | Game loops, input, state machines, core patterns |
| 02 | Graphics & Animation | 031–060 | Sprites, tweening, particles, shaders, game feel |
| 03 | Physics & Collision | 061–090 | AABB, SAT, GJK, rigid bodies, fluids, determinism |
| 04 | Game AI | 091–120 | A*, navmesh, behavior trees, GOAP, MCTS, flocking |
| 05 | Procedural Generation | 121–150 | Noise, dungeons, WFC, terrain, loot, worlds |
| 06 | Engine Architecture | 151–180 | ECS, job systems, allocators, scripting, tooling |
| 07 | Gameplay Systems | 181–210 | Inventory, quests, combat, economy, genre systems |
| 08 | Audio, UI & Tools | 211–240 | Adaptive audio, GUI, editors, analytics |
| 09 | Networking & Multiplayer | 241–270 | Prediction, rollback, lockstep, matchmaking, backend |
| 10 | 3D Graphics & Engines | 271–300 | Rasterizers, PBR, shadows, voxels, Three.js, Godot |
| 11 | Performance & Internals | 301–330 | Profiling, DOD, SIMD, VMs, emulators |
| 12 | Capstones & Live Ops | 331–365 | Complete games and production game services |

**Stacks used:** TypeScript/Canvas/WebGL2, Python/pygame, C++/SDL2/raylib/OpenGL, Rust/macroquad/Bevy, Go/Ebitengine, C#/MonoGame/.NET, Lua/LÖVE, Java/libGDX, Three.js, Godot 4, and more.

## Engineering principles across every project

- **Simulation separate from presentation.** Game rules live in pure, framework-free modules, so they can be unit-tested headlessly. Rendering is a thin shell on top.
- **Tests that run.** Every project ships automated tests for its core logic.
- **Documented decisions.** Each README explains why the design was chosen and what it costs.
- **Idiomatic code** for each language and ecosystem, with standard build files.

See [CONVENTIONS.md](CONVENTIONS.md) for the full standard.

## Built projects

| # | Project | Stack | Level |
|---|---------|-------|-------|
| 001 | [Fixed-Timestep Pong](projects/001-fixed-timestep-pong/) | TypeScript + Canvas | Starter |
| 002 | [Input Action Mapping](projects/002-input-action-mapping/) | Python + pygame | Starter |
| 003 | [Stack-Based State Machine](projects/003-stack-based-state-machine/) | Lua + LÖVE | Starter |
| 004 | [Scene Manager & Transitions](projects/004-scene-manager-transitions/) | C# + MonoGame | Starter |
| 005 | [Deterministic RNG & Replays](projects/005-deterministic-rng-replays/) | Go + Ebitengine | Intermediate |
| 006 | [Command Pattern Undo](projects/006-command-pattern-undo/) | Python | Starter |
| 007 | [Tetris with SRS](projects/007-tetris-with-srs/) | Rust + macroquad | Intermediate |
| 008 | [Match-3 Board Engine](projects/008-match-3-board-engine/) | TypeScript + Canvas | Starter |
| 009 | [Minesweeper with Hint Solver](projects/009-minesweeper-with-hint-solver/) | Java + libGDX | Starter |
| 010 | [2048 as a Pure Reducer](projects/010-2048-as-a-pure-reducer/) | TypeScript | Starter |
| 011 | [Space Invaders with Object Pools](projects/011-space-invaders-with-object-pools/) | C++ + SDL2 | Intermediate |
| 012 | [2D Camera Systems](projects/012-2d-camera-systems/) | Python + pygame | Starter |
| 013 | [Coroutines & Timers](projects/013-coroutines-timers/) | Lua + LÖVE | Starter |
| 014 | [Tiled Map Loader](projects/014-tiled-map-loader/) | Go + Ebitengine | Intermediate |
| 015 | [Platformer Character Controller](projects/015-platformer-character-controller/) | C# + MonoGame | Intermediate |
| 016 | [Top-Down Movement & Dash](projects/016-top-down-movement-dash/) | Rust + macroquad | Starter |
| 017 | [Game Settings System](projects/017-game-settings-system/) | Python | Starter |
| 018 | [Versioned Save Files](projects/018-versioned-save-files/) | C# (.NET) | Intermediate |
| 019 | [Typed Event Bus](projects/019-typed-event-bus/) | TypeScript | Starter |
| 020 | [Achievement System](projects/020-achievement-system/) | Java | Starter |
| 021 | [Time Scaling & Hit-Stop](projects/021-time-scaling-hit-stop/) | Lua + LÖVE | Starter |
| 022 | [Local High Score Service](projects/022-local-high-score-service/) | Go | Starter |
| 023 | [Frogger with Data-Driven Lanes](projects/023-frogger-with-data-driven-lanes/) | Python + pygame | Starter |
| 024 | [Pac-Man Ghost Targeting](projects/024-pac-man-ghost-targeting/) | TypeScript + Canvas | Intermediate |
| 025 | [Turn-Based Game Core](projects/025-turn-based-game-core/) | Python | Starter |
| 026 | [Bitboard Chess Move Generator](projects/026-bitboard-chess-move-generator/) | Rust | Intermediate |
| 027 | [Card Game Framework](projects/027-card-game-framework/) | C# (.NET) | Intermediate |
| 028 | [Debug Overlay & Console](projects/028-debug-overlay-console/) | C++ + raylib | Intermediate |
| 029 | [Headless Simulation Harness](projects/029-headless-simulation-harness/) | Python | Intermediate |
| 030 | [Foundations Capstone: Mini 2D Engine](projects/030-foundations-capstone-mini-2d-engine/) | TypeScript + Canvas | Advanced |
| 031 | [Sprite Sheet Animator](projects/031-sprite-sheet-animator/) | Python + pygame | Starter |
| 032 | [Texture Atlas Packer](projects/032-texture-atlas-packer/) | Go | Intermediate |
| 033 | [Tweening & Easing Library](projects/033-tweening-easing-library/) | TypeScript | Starter |
| 034 | [Pooled Particle System](projects/034-pooled-particle-system/) | C++ + raylib | Intermediate |
| 035 | [Parallax Endless Runner](projects/035-parallax-endless-runner/) | Lua + LÖVE | Starter |
| 036 | [Animation State Machine](projects/036-animation-state-machine/) | C# + MonoGame | Intermediate |
| 037 | [2D Skeletal Animation](projects/037-2d-skeletal-animation/) | TypeScript + Canvas | Advanced |
| 038 | [Two-Bone IK](projects/038-two-bone-ik/) | Rust + macroquad | Intermediate |
| 039 | [Procedural Creature Animation](projects/039-procedural-creature-animation/) | TypeScript + Canvas | Intermediate |
| 040 | [Sprite Batch Renderer](projects/040-sprite-batch-renderer/) | C++ + SDL2 | Advanced |
| 041 | [2D Lights & Shadows](projects/041-2d-lights-shadows/) | TypeScript + WebGL2 | Advanced |
| 042 | [Pixel-Perfect Scaling & CRT Shaders](projects/042-pixel-perfect-scaling-crt-shaders/) | TypeScript + WebGL2 | Intermediate |
| 043 | [Screen Transitions & Post FX](projects/043-screen-transitions-post-fx/) | Go + Ebitengine | Starter |
| 044 | [Bitmap Font Renderer](projects/044-bitmap-font-renderer/) | C++ + SDL2 | Intermediate |
| 045 | [Trails & Ribbons](projects/045-trails-ribbons/) | TypeScript + Canvas | Starter |
| 046 | [Game Feel Toolkit](projects/046-game-feel-toolkit/) | Lua + LÖVE | Starter |
| 047 | [Isometric Renderer](projects/047-isometric-renderer/) | Python + pygame | Intermediate |
| 048 | [Hex Grid Library](projects/048-hex-grid-library/) | TypeScript | Intermediate |
| 049 | [Day/Night Cycle](projects/049-day-night-cycle/) | C# + MonoGame | Starter |
| 050 | [Spring-Based 2D Water](projects/050-spring-based-2d-water/) | Rust + macroquad | Intermediate |
| 051 | [Destructible Pixel Terrain](projects/051-destructible-pixel-terrain/) | C++ + raylib | Advanced |
| 052 | [Metaball Rendering](projects/052-metaball-rendering/) | TypeScript + WebGL2 | Intermediate |
