# 020 — Achievement System

> A data-driven achievement system: the game only announces facts, an observer turns them into stats, and the stats unlock achievements. Progress toasts, hidden achievements, meta-achievements, and saves are all included.

**Stack:** Java · **Level:** Starter · **Track:** Foundations

## What it is

A small auto-played arena game (a hero swings at slimes, bats, and golems, chains combos, picks up coins, and dies now and then) drives a reusable achievement system. Achievements are defined in a plain-text catalog that designers can edit. The console front end shows unlock and progress toasts as they would appear in a game, prints the achievement board at the end, and can save and resume progress across runs.

```
Arena run: seed 7, 180 simulated seconds, 16 achievements in catalog

[   1.0s] * UNLOCKED  First Blood      Defeat your first enemy.  +5 pts
[   3.5s]   progress  Chain Reaction   Reach a 5-kill combo.  2 / 5
[   6.0s] * UNLOCKED  Chain Reaction   Reach a 5-kill combo.  +10 pts
[   9.0s] * UNLOCKED  Giant Killer     Defeat a golem.  +15 pts
  ...
[  59.0s] * UNLOCKED  Monster Hunter   Earn all three hunting medals.  +30 pts
[  61.5s] * UNLOCKED  Overachiever     Unlock 10 achievements.  +50 pts

Achievements  14/16  (235 points)
  [x] First Blood      ####################           +5 pts
  [?] ???              Hidden achievement
  [ ] Treasure Hoard   #################... 427/500   Collect 500 coins.
  [x] Speed Demon      ####################           +25 pts
  ...
```

## Gaming technique

Achievements (trophies, badges, medals) reward players for milestones and for trying things they would otherwise skip. Steam, Xbox, PlayStation, and mobile platforms all have them, and most games also keep an in-game list. A good system has to handle a few things beyond `if (kills == 100) unlock()`:

- **Stats in the middle.** Gameplay events (`EnemyDefeated`, `LevelCompleted`) are short-lived. Achievements read *stats* (`enemies.defeated`, `combo.best`, `level.fastestSeconds`), which are durable, saveable, and match how platform services such as Steam Stats work. Stats come in three kinds here: counters that only grow, bests that keep a maximum, and records that keep a minimum.
- **Data-driven definitions.** The catalog (`src/main/resources/achievements.txt`) lists every achievement with a criterion such as `enemies.defeated.slime >= 50`, `level.fastestSeconds <= 8`, or `all slime_slayer, bat_swatter, giant_killer`. Designers can add or retune achievements without touching code. The parser reports errors by line number.
- **Progress tracking with throttling.** "Defeat 100 enemies" should say "25 / 100" now and then, not toast on every kill. The tracker only notifies when an achievement crosses a milestone (quarters by default).
- **Hidden achievements.** These show as `???` and send no progress notifications, so they don't spoil surprises, but they unlock like any other.
- **Meta and compound achievements.** "Unlock 10 achievements" and "Earn all three hunting medals" depend on other unlocks. Each unlock bumps a derived `achievements.unlocked` stat, so these cascade through the same evaluation loop as everything else. One kill can unlock a base achievement, a compound one, and a meta one in the right order.
- **Notification queue.** Unlocks come in bursts. The toast queue shows one at a time. Unlocks go ahead of waiting progress toasts, a newer progress toast replaces an older one for the same achievement, and the backlog is bounded without ever dropping an unlock.
- **Saves and patches.** Loading a save restores progress silently, without re-announcing old unlocks. Unlocks for achievements removed in a patch are dropped. `reconcile()` then grants achievements that a newly added catalog entry says the player has already earned, flagged as *retroactive*, which is what games do after adding achievements in an update.

## Software engineering concepts

- **Observer pattern, twice.** `ArenaSimulation` publishes `GameEvent`s to a `Consumer<GameEvent>` and has no idea achievements exist. `AchievementTracker` is that consumer, and it in turn notifies `AchievementListener`s (the toast notifier here; a Steam bridge or analytics in a real game). Each layer can be replaced or tested alone.
- **Sealed interfaces and records.** `GameEvent` and `Criterion` are sealed hierarchies of immutable records. `StatRules.arena()` switches over events exhaustively, so adding an event type is a compile error until it is handled.
- **Strategy via data.** Each `Criterion` is a small strategy object that reports its own `dependencies()` and computes `Progress`. The catalog builds a reverse index from stat key to achievements, and the tracker uses `Stats`' dirty set to re-check only the achievements that read a changed stat.
- **Validate at the boundary.** `AchievementCatalog` rejects duplicate ids, unknown references, and requirement cycles (`a -> b -> c -> a`) at load time with a depth-first search. That way the runtime never has to cope with an achievement that can't be unlocked.
- **Consistent state before notifying.** The tracker finishes updating all stats and unlocks for an event before it dispatches any callback. Events that a listener posts during a callback (for example "reward: 50 coins") are queued and processed afterwards. A throwing listener doesn't stop other listeners from being notified. The first error is rethrown at the end with the others attached as suppressed exceptions.
- **Injected time and randomness.** `ArenaSimulation` takes a `RandomGenerator` and `update(dt)`. `ToastQueue.update(dt)` carries leftover time into the next toast, and a test checks that it shows the same timeline at 20 and 60 FPS. A seeded run unlocks the same achievements every time.
- **Defensive persistence.** The save is a versioned, human-readable text format that rejects malformed lines, unknown records, and future versions. Derived totals (points and unlocked count) are recomputed from the catalog instead of trusted from the file. The demo writes saves to a temporary file and then moves it into place, so a crash can't corrupt them.

**Trade-offs**

- The catalog's criteria are deliberately limited (`>=`, `<=`, `all`). A scripting language or expression trees would allow "kill 10 bats with a 5+ combo while under 1 HP". In return they make validation and progress reporting much harder, and most shipped games get by with stat thresholds plus a few custom flags set in code.
- Rule-specific achievements like "flawless level" are turned into stats in `StatRules` (in code), not in data. This keeps the catalog simple but means a new *kind* of fact needs a code change.
- The dirty-key index makes evaluation cost proportional to what changed instead of catalog size. This matters little with 16 achievements but a lot with 1,000 and 60 events per second. The cost is that every criterion must declare its dependencies correctly.
- Stats are `long` and grow-only, which rules out "reset on death" counters. Those would need session-scoped stats alongside the lifetime ones.

## Architecture

```mermaid
flowchart LR
  Sim[ArenaSimulation<br/>update dt, rng] -->|GameEvent| Tracker
  subgraph Tracker[AchievementTracker]
    Rules[StatRules] -->|writes| Stats[(Stats<br/>dirty keys)]
    Stats -->|changed keys| Index[Catalog index]
    Index -->|candidates| Eval[Criterion.progress]
    Eval -->|unlock bumps<br/>achievements.unlocked| Stats
  end
  Catalog[achievements.txt] --> Parser[CatalogParser] --> Index
  Tracker -->|onProgress / onUnlocked| Notifier[ToastNotifier] --> Queue[ToastQueue<br/>update dt]
  Queue --> Console[ConsoleDemo renderer]
  Tracker <-->|snapshot / restore| Codec[SaveCodec] <--> File[(save file)]
```

Everything under `core/` and `sim/` is plain Java with no I/O. `app/ConsoleDemo` is the only class that touches the console, files, or the real clock.

## Build, run, and test

Requires JDK 21+ and Gradle 8+.

```bash
cd projects/020-achievement-system

# test
gradle test

# run a 3-minute simulated session
gradle run

# keep progress between runs, try another seed, or watch at real speed
gradle run --args="--save progress.txt"
gradle run --args="--save progress.txt --seed 8"
gradle run --args="--seconds 60 --realtime"
```

Without Gradle, compile and run with the JDK alone:

```bash
javac -d out $(find src/main/java -name '*.java') && cp src/main/resources/achievements.txt out/
java -cp out gamedev.achievements.app.ConsoleDemo --save progress.txt
```

The 44 JUnit 5 tests cover stats, catalog parsing and validation, the tracker (thresholds, milestone throttling, hidden, cascades, re-entrant listeners, failing listeners, save and restore, retroactive reconcile), the toast queue, the save codec, and the simulation (including a seeded end-to-end run).

> **Note:** these tests were last verified in a sandbox that couldn't reach Maven Central to download JUnit. They were compiled with `-Xlint:all -Werror` and run there against a minimal stand-in for the JUnit API, and all 44 passed. On a normal machine `gradle test` downloads JUnit and runs them as usual.

## Project structure

```
020-achievement-system/
├── build.gradle, settings.gradle
├── src/main/java/gamedev/achievements/
│   ├── core/
│   │   ├── GameEvent.java            sealed event hierarchy (what the game announces)
│   │   ├── Stats.java, StatKeys.java counters / bests / records with dirty tracking
│   │   ├── StatRules.java            events -> stat writes (the only game-specific glue)
│   │   ├── Criterion.java            AtLeast, AtMost, AllOf + Progress
│   │   ├── AchievementDefinition.java, AchievementCatalog.java (validation, reverse index)
│   │   ├── CatalogParser.java        text catalog -> definitions, line-numbered errors
│   │   ├── AchievementTracker.java   observer: evaluate, cascade, notify, snapshot/restore
│   │   ├── AchievementListener.java, Unlock.java, TrackerConfig.java, TrackerSnapshot.java
│   │   ├── ToastQueue.java, Toast.java, ToastNotifier.java   notification queue
│   │   └── SaveCodec.java            versioned text save format
│   ├── sim/ArenaSimulation.java, ArenaConfig.java   auto-played game producing events
│   └── app/ConsoleDemo.java, DemoOptions.java       console renderer, CLI, file I/O
├── src/main/resources/achievements.txt             the catalog
└── src/test/java/gamedev/achievements/{core,sim}/  JUnit 5 tests
```

## Possible extensions

- A platform bridge listener that mirrors unlocks to a mocked Steamworks or console trophy API, with an offline retry queue.
- Session-scoped stats ("in a single run") alongside lifetime stats, reset by a `RunStarted` event.
- Time-windowed criteria such as "defeat 10 enemies within 5 seconds", using a ring buffer of timestamps fed by `dt`.
- Rarity statistics ("unlocked by 3.2% of players") from aggregated mock telemetry.
- A Swing or LibGDX front end that animates toasts sliding in using `ToastQueue.currentAge()`.
- Hot-reloading the catalog file during development and running `reconcile()` on the live tracker.
