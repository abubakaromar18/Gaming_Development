# 018 — Versioned Save Files

> A save system that survives patches, power cuts and flipped bits: a checksummed binary container, a chain of one-step schema migrations from v1 to v4, and atomic writes with a rolling backup, checked by crashing the save at every byte.

**Stack:** C# (.NET 8) · **Level:** Intermediate · **Track:** Foundations

## What it is

A reusable save library (`SaveFiles.Core`), a small headless RPG loop that generates realistic save data, and a `savefiles` console tool that plays, saves, loads, damages files on purpose and writes saves from retired schema versions so you can watch each defence work. It uses only the base class library; `System.Text.Json` is built in.

```
$ savefiles demo
== 2. Damage one byte of hero.sav. The checksum catches it and the loader falls back to the backup.
Flipped bit 5 of byte 177 in /tmp/savefiles-demo-kmQHhV/hero.sav.
Status: RecoveredFromBackup
  rejected hero.sav: Corrupt: Checksum mismatch: stored 0x3579B53A, computed 0x29133246.
  loaded hero.sav.bak (schema v4)
  Ada  lv 4  xp 725  gold 313  gems 3  at (205.2, -96.1)  played 0:02:00
  items: core:potion_minor x6, core:arrow x15, core:slime_jelly x1

== 4. A save from schema v1 (an old build) is migrated v1 → v2 → v3 → v4 on load.
Status: Loaded
  loaded old.sav (schema v1)
  migrated v1→v2: stack inventory, group position
  migrated v2→v3: profile, wallet, playtime, quests
  migrated v3→v4: namespace item ids
  Ada  lv 1  xp 0  gold 120  gems 0  at (3.5, -2.0)  played 0:00:00
  items: core:sword x1, core:potion_minor x2, core:arrow x1

== 5. A save from a newer build (schema v9) is refused, not guessed at.
Status: Unrecoverable
  rejected future.sav: FutureVersion: Save is schema v9, newer than this build (v4). Update the game to load it.
```

## Gaming technique

A save file has to last longer than the code that wrote it. Players carry saves across years of patches, between platforms, through cloud sync, and onto failing SD cards. Three separate problems hide in "just serialize the state":

**1. Schema evolution.** Every patch changes the data: an inventory becomes stacks, a second currency appears, item ids get namespaces so DLC can't collide with base content. The file records which schema it uses, and a load runs *migrations*, small functions that each rewrite version N into N + 1:

| Version | What changed | Migration |
|---|---|---|
| v1 | `playerName`, `gold`, loose `x`/`y`, one inventory entry per item | — |
| v2 | inventory stacked as `{id, count}`; `position {x, y}` | `V1StackInventory` |
| v3 | `profile {name, level, xp}`, `wallet {gold, gems}`, `playtimeSeconds`, `quests` | `V2AddProgression` (explicit defaults) |
| v4 | namespaced ids (`core:sword`), `potion` renamed to `core:potion_minor` | `V3NamespaceItemIds` (merges colliding stacks) |

Migrations chain, so a v1 save runs all three. Supporting version 5 means writing one more step, not one per old version. A save from a *newer* build is refused with a clear message instead of being half-read, so a player who rolls back a patch doesn't silently lose their progress.

**2. Integrity.** A 16-byte header holds a magic number, the container and schema versions, the exact payload length and a CRC-32 over the header and payload. Truncation, trailing bytes and every single-bit flip are detected (the tests try all of them) before any JSON is parsed.

**3. Crash safety.** Writing over `slot.sav` in place means a crash halfway leaves half a file: the old save is gone and the new one is incomplete. Instead the game writes `slot.sav.tmp`, flushes it to the device, reads it back, then *renames* it over `slot.sav` while the old file becomes `slot.sav.bak`. A rename is atomic, so at every instant at least one complete, checksummed copy exists. The loader tries the main file, then the backup, and explains each rejection.

Shipped games do the same: console certification (TRCs/XRs) requires that a power loss during a save never corrupts existing data, which is why many games show "do not turn off the console" and keep two rotating save slots. Long-running games such as Factorio ship migration scripts with each release so old saves keep loading.

## Software engineering concepts

- **Separate the integrity, versioning and schema layers:** `SaveCodec.Decode` is a pipeline of stages that each fail in their own way: container (`Corrupt`/`UnsupportedFormat`) → JSON parse → version check and migrations (`FutureVersion`/`TooOld`/`MigrationFailed`) → schema rules (`InvalidData`). Each stage is tested on its own, and the game shows a different message for each kind of failure.
- **One in-memory model, migrations on the document tree:** C# only has `SaveGame` at the current version. Old shapes exist only as JSON that `ISaveMigration`s rewrite on a `JsonObject`. The game never branches on "if version < 3", and old types don't stay in the codebase forever.
- **Fail fast at startup:** `MigrationPipeline` checks its chain when it is built (no gaps, no duplicates, nothing past the current version). A forgotten migration breaks the first test run, not a player's save months later.
- **Golden files:** `Golden.V1/V2/V3` are frozen copies of what each release wrote. Tests prove that every released version still loads, and that v1 and v2 saves of the same game come out identical.
- **Hand-written mapping:** `SaveSerializer` maps fields explicitly instead of using reflection, so renaming a C# property can't silently change the file format. Output is byte-stable (fixed key order, sorted quests), so the same seed gives the same file bytes.
- **Validate on write as well as on read:** `SaveCodec.Encode` runs the loader's rules on what it is about to write. A game bug that produces negative gold fails at save time, loudly, rather than producing a file that can never load again.
- **Expected failures as values:** `Load` returns a `LoadResult` (`Loaded`, `RecoveredFromBackup`, `NotFound`, `Unrecoverable`) with a `FileProblem` per rejected file. Missing or damaged saves are normal events the UI must branch on. Exceptions are kept for programmer errors and failed writes.
- **A file-system seam for fault injection:** `IFileSystem` has six methods. Tests swap in `CrashingFileSystem`, which kills the save at every possible step (every prefix of the temp file, and between the two renames of the backup rotation), "reboots", and asserts that the slot loads either the old game or the new one. A control test shows the naive in-place write losing the save at *every* crash point.
- **Don't let damage spread:** before rotating `slot.sav` into `.bak`, the service checks that the main file is intact. Otherwise saving over a corrupt main file would push out the one good backup the loader had just fallen back to. A mutation check (removing that guard) is caught by the tests.
- **Injected time and randomness:** `GameSession.Update(dt)` never reads a clock, encounters use an accumulator so a 10 s frame and 100 × 0.1 s frames give the same result, and loot comes from an injected PCG32 (checked against the reference vector).
- **Trade-offs:**
  - *JSON payload vs. binary:* JSON is readable in a hex editor, diffable and easy to migrate as a tree. It costs size and parse time; a game with megabyte-sized worlds would compress it or switch to a binary format, which the separate container version allows.
  - *CRC-32 vs. HMAC:* a CRC catches accidental damage only. Anyone can recompute it after editing. An HMAC stops casual editing only as long as its key stays out of the shipped binary, which it usually doesn't. For a single-player game, detecting damage is the goal.
  - *Migrating on load vs. rewriting all saves at patch time:* lazy migration never touches files the player doesn't open and keeps the original as `.bak` after the first new save, at the cost of running the chain on every load of an old file. That costs microseconds here.
  - *Lossy edge case:* when the v4 rename merges two stacks above 999, the excess is clamped. The alternative was a file that the v4 rules would reject. The choice and its test are written down so it isn't an accident.
  - *Saved vs. transient state:* heading and encounter timers are not saved and reset on load, like checkpoint-based games. Saving the RNG state too would make "save, load, continue" bit-identical to never saving, at the cost of a bigger schema.
  - *Durability limits:* `Flush(true)` syncs the file, but .NET has no portable way to fsync the *directory*, so on some Linux file systems the rename itself could be lost on power failure (the old save survives, so it's still safe). Atomic `File.Replace` also depends on the file system: network shares and some FAT drivers don't guarantee it.
  - *Offline test harness:* the test project uses real xUnit normally, or a small in-repo copy of the same API (`OfflineHarness/`) for machines without NuGet access. That copy must be kept in step with the assertions the tests use.

## Architecture

```mermaid
flowchart LR
  subgraph Game
    GS[GameSession<br/>Update dt, IRandom] -->|Snapshot| SG[SaveGame v4 model]
  end
  subgraph Codec[SaveCodec: bytes ⇄ model, no I/O]
    SG --> SER[SaveSerializer<br/>ToJson + validate] --> CT[SaveContainer<br/>header + CRC-32]
    CT2[SaveContainer.Decode<br/>magic, length, CRC] --> MP[MigrationPipeline<br/>v1→v2→v3→v4] --> SER2[SaveSerializer.FromJson<br/>schema rules] --> SG2[SaveGame]
  end
  subgraph Storage[SaveService]
    CT -->|write .tmp, flush, verify| FS[(IFileSystem)]
    FS -->|rename .tmp→.sav, .sav→.bak| FS
    FS -->|.sav, then .bak| CT2
  end
  FS --- PFS[PhysicalFileSystem]
  FS -. tests .- CFS[CrashingFileSystem / InMemory]
  CLI[savefiles CLI] --> GS
  CLI --> Storage
```

## Build, run, and test

```bash
# install: .NET 8 SDK (https://dot.net). The core and CLI have no NuGet dependencies.

# run
dotnet run --project src/SaveFiles.Cli -- demo                          # guided tour in a temp dir
dotnet run --project src/SaveFiles.Cli -- play --slot hero --seed 7 --seconds 300
dotnet run --project src/SaveFiles.Cli -- load --slot hero
dotnet run --project src/SaveFiles.Cli -- corrupt saves/hero.sav       # then load again
dotnet run --project src/SaveFiles.Cli -- legacy --slot old --version 1 # then: load --slot old
dotnet run --project src/SaveFiles.Cli -- inspect saves/old.sav

# test (103 tests)
dotnet test tests/SaveFiles.Core.Tests

# test without NuGet access: same test files, in-repo xUnit stand-in
OfflineHarness=true dotnet run --project tests/SaveFiles.Core.Tests
OfflineHarness=true dotnet run --project tests/SaveFiles.Core.Tests -- Crash   # filter by name
```

Saves go to `./saves` unless you pass `--dir`. Exit codes: 0 success, 1 a file could not be used, 2 bad arguments.

**What was verified for this commit:** the core, the CLI and the full suite (103 tests) were built and run with the offline harness on .NET 8 in a Linux sandbox without NuGet access, and `savefiles demo` was run end to end. `dotnet test` with the real xUnit packages needs a machine with NuGet access.

## Project structure

```
SaveFiles.sln
Directory.Build.props              shared settings: net8.0, nullable, C# 12
src/SaveFiles.Core/
  SaveCodec.cs                     bytes ⇄ SaveGame: container → migrate → validate
  SaveProblem.cs                   failure kinds + SaveFileException
  Integrity/Crc32.cs               table-driven, incremental CRC-32
  Format/SaveContainer.cs          16-byte header: magic, versions, length, checksum
  Schema/SaveGame.cs               the current (v4) model
  Schema/SaveSerializer.cs         explicit JSON mapping and schema rules
  Schema/JsonRead.cs               strict, path-reporting JSON accessors
  Schema/SaveSchema.cs             CurrentVersion and the migration registry
  Migration/ISaveMigration.cs      one-step migration contract
  Migration/MigrationPipeline.cs   chain validation and execution
  Migration/Migrations.cs          v1→v2, v2→v3, v3→v4
  Storage/SaveService.cs           atomic save, backup rotation, fallback load
  Storage/IFileSystem.cs           six-method seam; PhysicalFileSystem.cs implements it
  Storage/SaveOptions.cs           directory, extension, backup, verify flags
  Storage/LoadResult.cs            LoadStatus, FileProblem
  Game/GameSession.cs              headless RPG loop that produces save data
  Game/SessionTuning.cs            validated tuning record
  Randomness/Pcg32.cs              seeded RNG
src/SaveFiles.Cli/                 savefiles: play, load, inspect, legacy, corrupt, demo
tests/SaveFiles.Core.Tests/
  CrashSafetyTests.cs              crash at every step of a save, then reboot and load
  SaveServiceTests.cs              rotation, fallback, corrupt-main guard, slot names
  MigrationTests.cs                pipeline validation + each step against golden files
  SerializerTests.cs               schema rules with JSON paths; codec stages
  SaveContainerTests.cs            every truncation and every bit flip
  IntegrityTests.cs                CRC-32 and PCG32 reference vectors
  GameSessionTests.cs              determinism, frame-rate independence, 200-session stress
  PhysicalFileSystemTests.cs       the same flow on a real temp directory
  Doubles/                         InMemory, Crashing and FaultyRead file systems
  OfflineHarness/                  xUnit stand-in for offline machines
```

## Possible extensions

- Promote a fully written, checksum-valid `.tmp` on load, so a crash after the write but before the rename keeps the *new* save.
- Compress the payload (Brotli or Deflate) with a container flag, and benchmark load time for large worlds.
- Save the RNG state and transient timers so that save, load, continue is bit-identical to never saving.
- Add an HMAC option keyed per platform account, to show tamper evidence and where it stops helping.
- Async saves on a worker thread with a snapshot copy, so autosaves never hitch the frame.
- Cloud-sync conflict handling: keep per-device saves and pick by playtime or ask the player.
- A `downgrade` path that exports a newer save to an older schema for players who roll back a patch.
