# 049 — Day/Night Cycle

> A village on a hillside that runs through a full day: keyframed sky and ambient light, a sun and moon on a real arc, time-of-day color grading, and lamps that switch on one by one at dusk.

**Stack:** C# + MonoGame · **Level:** Starter · **Track:** Graphics & Animation

## What it is

A MonoGame scene with a 24-hour clock running fast (one day lasts 4 real minutes by default). Everything you see is lit from one set of time-of-day keyframes: the sky gradient, the light on the hills and houses, how much the distant hills fade into the haze, when the stars come out, and a screen-wide color grade. Press `G` to turn the grade off and see how much of the mood comes from it. A strip along the bottom shows the whole day's horizon color, with a marker for the current time.

![The same landscape at 00:00, 05:30, 06:18, 09:00, 12:15, 17:42, 18:36 and 20:00](docs/contact-sheet.png)

*Rendered headlessly by the preview tool in this project (`DayNight.Preview`), from left to right and top to bottom: midnight, pre-dawn, sunrise, morning, noon, golden hour, sunset, night.*

## Gaming technique

**Keyframed time of day.** Artists don't light every minute of a day. They author a handful of moments (midnight, the blue hour before dawn, sunrise, noon, golden hour, sunset, dusk) and the engine blends between them. `KeyframeTrack<T>` stores keys by hour on a 24-hour loop. It finds the two keys around the current hour with a binary search, and blends them with smoothstep, so the light doesn't change rate abruptly at a key. After the last key of the day it blends toward the first key of the next, so 23:59 flows into 00:01 without a seam. The keys are bunched around sunrise and sunset because that's where real light changes fastest. The middle of the day needs only one key.

**Blend in linear light.** Every authored color is an sRGB hex code, converted to linear light once (`LinearColor.FromHex`). All blending, lighting (albedo × ambient) and grading happens in linear light, and colors are encoded back to sRGB only on output. Blending sRGB values directly makes every transition dip too dark in the middle. Black and white averaged in linear light give sRGB 188, not 128, and a test checks that.

**Ambient light, aerial perspective and emitters.** Surfaces take on the ambient color and intensity, so walls go golden at 17:42 and blue-grey at night. Each hill layer also mixes toward the horizon sky color by its distance (`Haze`). That's aerial perspective, the cheapest depth cue there is, and it makes the far ridge glow pink at dawn. Lamps, windows, the sun and the moon add their own light with additive glows, so they stay bright whatever the ambient light is doing.

**Color grading.** A per-key `ColorGrade` (exposure, saturation, contrast around mid grey, and a tint) is applied to every final color. Night gets less saturation and a blue tint, and golden hour gets a warm tint and some extra saturation. This is the same job a post-process LUT does in shipped games. Here it's a pure function applied on the CPU per draw call, which is cheap because the scene has only about a thousand draw calls.

**A sun path that respects the schedule.** `SunPath` stretches the visible half of a circle over the hours from sunrise to sunset, and the hidden half over the night. The sun sits exactly on the horizon at the authored sunrise and sunset even though day and night have different lengths. The moon rides the opposite side.

**Lamps with hysteresis and stagger.** Every lamp has its own switch-on threshold, jittered ±30% by the seeded RNG, so the village lights come on one after another through dusk instead of all in the same frame. A lamp switches off only once the light has risen a margin *above* its threshold. Without that margin, a light level sitting right on a threshold makes the lamp flicker every frame. Lamps fade over 0.6 *real* seconds, as stars twinkle on real time, so neither strobes when the clock runs at high speed.

**Phases for gameplay.** `DayPhase` (Night, Dawn, Day, Dusk) and the `PhaseChanged` event are what gameplay code listens to: shops closing, night spawn tables, NPC schedules.

Shipped examples: *Minecraft* and *Terraria* have a sky color and light level driven by the time of day. *The Legend of Zelda: Breath of the Wild* and *Red Dead Redemption 2* author time-of-day keyframes for sky, fog and grading. *Stardew Valley* tints the screen in the evening and lights windows at night. In *Animal Crossing* the game clock follows the real one.

## Software engineering concepts

- **Data-driven configuration:** the whole look of the day is one table in `Profiles.Temperate()`, validated once in the `DayNightProfile` constructor. Retuning dusk means editing a row, not code, and a bad schedule (sunset before sunrise, twilight longer than the night) fails at startup instead of rendering wrongly.
- **A generic, reusable track:** `KeyframeTrack<T>` takes an interpolator delegate, so the same code blends floats in tests and whole `Atmosphere` records in the game. Adding a field to `Atmosphere` means adding one line to its `Lerp`.
- **Injected time and randomness:** `GameClock` never reads the wall clock. The host passes real seconds, and a scale turns them into game hours. The landscape and lamp jitter come from a seeded `Rng`. Tests run a whole day in microseconds and get the same village every time.
- **Sub-stepping:** `DayNightWorld.Update` splits a long frame (a stall, or a high time scale) into slices of at most 15 game minutes, so no phase change or lamp switch is skipped. `SkipTo` uses the same slices to fast-forward, and then settles the lamps so they don't visibly fade after a jump. `Scrub` sets the time directly, forwards or backwards, for debug scrubbing.
- **Simulation separate from presentation:** `SceneComposer` turns world state into three primitives on an `ICanvas` (rectangles, discs and additive glows). Three implementations exist: MonoGame's `SpriteBatchCanvas`, the preview tool's `SoftwareCanvas`, and the tests' `RecordingCanvas`. Tests can therefore assert "stars at midnight, none at noon" or "lamps glow at night" without a GPU.
- **Value types for colors and state:** `LinearColor`, `ColorGrade`, `Atmosphere` and `CelestialPosition` are `readonly record struct`s. They're immutable, allocation-free and compared by value, which makes "scrubbing to 2:00 gives exactly the track's value at 2:00" a one-line assertion.
- **Trade-offs:**
  - Grading on the CPU per draw call is simple and testable, but a real game with textured art would grade the final image in a shader, usually with a 3D LUT baked from these same parameters.
  - Keyframes are in absolute hours. That's simple to author, but changing sunrise for the seasons would need keys relative to sunrise and sunset (see extensions).
  - Lamp thresholds use ambient luminance rather than the clock. Lamps then react correctly to anything that darkens the scene, such as a future storm, at the cost of being a little less direct to author than "on at 19:00".

## Architecture

```mermaid
flowchart LR
  subgraph Host["DayNight.Desktop (MonoGame)"]
    Keys[Keyboard] --> Game[DayNightGame]
    Game --> SBC[SpriteBatchCanvas]
  end
  subgraph Core["DayNight.Core (no MonoGame)"]
    Clock[GameClock] --> World[DayNightWorld]
    Profile[DayNightProfile + KeyframeTrack&lt;Atmosphere&gt;] --> World
    Sun[SunPath] --> World
    Land[Landscape - seeded Rng] --> World
    World --> Lamps[LampController]
    World --> Composer[SceneComposer]
    Composer -->|ColorGrade, linear to sRGB| Canvas[[ICanvas]]
  end
  Game -->|real dt| World
  Canvas --> SBC
  Canvas --> Soft[SoftwareCanvas - DayNight.Preview, PNG]
  Canvas --> Rec[RecordingCanvas - tests]
```

## Build, run, and test

```bash
# install: .NET 8 SDK (https://dot.net). MonoGame comes from NuGet on the first build.

# run the game
dotnet run --project src/DayNight.Desktop
dotnet run --project src/DayNight.Desktop -- 42 18     # seed 42, start at 18:00

# render the contact sheet headlessly (no GPU, no packages)
dotnet run --project src/DayNight.Preview -- --out sheet.png --seed 7
dotnet run --project src/DayNight.Preview -- --out raw.png --ungraded --width 640 --height 360

# test (core only, headless, 86 tests)
dotnet test tests/DayNight.Core.Tests

# test without NuGet access: same test files, in-repo xUnit stand-in
OfflineHarness=true dotnet run --project tests/DayNight.Core.Tests
OfflineHarness=true dotnet run --project tests/DayNight.Core.Tests -- Lamp     # filter by name
```

| Key | Action | | Key | Action |
|---|---|---|---|---|
| Space | pause / resume the clock | | G | color grading on/off |
| ↑ / ↓ | double / halve the time scale | | H | timeline strip on/off |
| ← / → (hold) | scrub backwards / forwards | | Esc | quit |
| 1 / 2 / 3 / 4 | skip to sunrise / noon / sunset / midnight | | | |

The window title shows the day, the time, the phase, the day length in real seconds, and how many lamps are lit.

**What was verified for this commit:** the core and all 86 tests were built and run on .NET 8 with the offline harness, in a Linux sandbox without NuGet access. The preview tool was built and run, and the contact sheet above is its output, checked by eye. The MonoGame host was type-checked against a stub of the MonoGame API it uses, but not compiled against the real package or run. `dotnet test` with real xUnit also needs NuGet access and was not run.

## Project structure

```
DayNightCycle.sln
Directory.Build.props                 # shared settings, offline restore
docs/contact-sheet.png                # output of DayNight.Preview
src/
├── DayNight.Core/                    # no MonoGame reference
│   ├── Colors/                       # LinearColor (sRGB ↔ linear), Rgba
│   ├── Time/                         # GameClock, KeyframeTrack<T> (24 h loop, easing)
│   ├── Lighting/
│   │   ├── Profiles.cs               # ← the file to tune: the day's keyframes
│   │   ├── DayNightProfile.cs        # schedule, phases, lamp thresholds, validation
│   │   ├── Atmosphere.cs             # sky, ambient, sun, stars, grade at one moment
│   │   ├── ColorGrade.cs             # exposure, saturation, contrast, tint
│   │   └── DayPhase.cs               # Night/Dawn/Day/Dusk and PhaseChange
│   ├── Sky/SunPath.cs                # sun and moon arc fitted to sunrise and sunset
│   ├── World/                        # Landscape (seeded generation), LampController
│   ├── Simulation/DayNightWorld.cs   # update, sub-stepping, SkipTo, Scrub, events
│   ├── Randomness/Rng.cs             # SplitMix64
│   └── Rendering/                    # ICanvas, SceneComposer (lighting and grading)
├── DayNight.Desktop/                 # MonoGame window, keyboard, SpriteBatch canvas
└── DayNight.Preview/                 # software canvas, PNG writer, contact sheet CLI
tests/DayNight.Core.Tests/
├── ColorTests.cs                     # sRGB round trip, linear blending, grading
├── KeyframeTrackTests.cs             # keys, easing, midnight wrap, validation
├── GameClockTests.cs                 # scale, days, drift, pause, scrubbing
├── ProfileTests.cs                   # phases, continuity, sun and moon path
├── LampTests.cs                      # hysteresis, fades, settling
├── LandscapeTests.cs                 # determinism, bounds, no overlapping houses
├── WorldTests.cs                     # full day, huge frames, frame-rate independence
├── ComposerTests.cs                  # what gets drawn at night vs noon
└── OfflineHarness/                   # xUnit stand-in and runner (offline mode only)
```

## Possible extensions

- **Seasons:** move sunrise and sunset through the year, and author keys relative to them so the look follows the schedule
- **A LUT pipeline:** bake each key's `ColorGrade` into a 3D lookup texture and grade the whole frame in one shader pass
- **Weather layered on top:** an overcast multiplier on ambient light and saturation. The lamps already react to light level, so they would come on during a storm.
- **Moon phases and a rotating star field** driven by the day counter
- **Gameplay hooks:** NPC schedules and spawn tables subscribed to `PhaseChanged`
- **Dynamic shadows** whose length and direction follow `SunPath`
