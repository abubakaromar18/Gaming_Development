# 027 — Card Game Framework

> A reusable deck/hand/pile/table model with transactional, undoable steps, powering a full Klondike Solitaire (draw 1 or 3, scoring, safe auto-move, double-click moves, hints, animated auto-complete, unlimited undo/redo) and a game of War on the same parts.

**Stack:** C# (.NET 8) · **Level:** Intermediate · **Track:** Foundations

## What it is

A card-game core library with no UI, clock or NuGet dependencies, plus a console front end that plays it.

```
 Klondike  draw 1  deal #4          score   25   moves    2   time 00:00

  ##    3♦                  A♦   A♠   --   --
  s     w                   f1   f2   f3   f4

  t1   t2   t3   t4   t5   t6   t7
  ..   ##   ##   ##   ##   ##   ##
       5♥   ##   ##   ##   ##   ##
            Q♠   ##   ##   ##   ##
                 7♠   6♥   ##   ##
                           ##   ##
                           8♣   ##
                                4♦
  stock 23  waste 1  unlimited redeals

  Hint: t5 → t4
> _
```

- `w t3` moves the waste card to column 3, `t1 t4 3` moves a 3-card run, `t2 f` sends a card home, and `t5` alone is a "double-click" that picks the best move.
- `u` / `r` undo and redo without limit. One undo takes back exactly one thing you did, including the card it revealed, the points it scored and any cards that flew home automatically.
- `h` gives a hint, and `c` auto-completes once every card is face up. Auto-complete is animated by real time fed into `Update(dt)`.
- `demo` lets the hint bot play a deal, `stats` measures its win rate over many seeded deals, and `war` plays War on the same framework.

## Gaming technique: a card-game framework

Solitaire, poker, deck-builders (*Slay the Spire*, *Balatro*), collectible card games (*Hearthstone*, *Marvel Snap*) and board-game adaptations all manipulate the same few things: **cards** that move between **ordered piles**, some face up and some face down, with **player hands**, a **shuffle** and **counters** such as score or mana. Studios build these as a shared model so each new game writes only its rules.

This project has three layers:

| Layer | Types | Knows about |
|---|---|---|
| Card model | `Card`, `Deck`, `Pile`, `PileCard`, `Hand`, `Table` | cards and where they lie, nothing about rules |
| Change model | `ITableStep` (`MoveStep`, `DealStep`, `FlipTopStep`, `CounterStep`), `TurnRecorder`, `UndoHistory` | how to change a table reversibly |
| Games | `KlondikeGame`, `KlondikeRules`, `KlondikeBot`, `WarGame` | legality, scoring, assists |

### Undo built in, not added later

A game never edits piles directly during play. Each player action becomes a **turn**: a list of small, exactly reversible steps.

```
player: "w t2"   (an example turn)
  └─ Turn "waste → t2 (+1 auto)"
       MoveStep   waste → t2 (1)         the move itself
       Counter    score +5               waste → tableau
       Counter    moves +1
       MoveStep   t4 → f2 (1)            safe auto-move: 2♥ flies home
       Counter    score +10
       FlipTopStep t4                    the card under it turns over
       Counter    score +5
undo = revert those steps last-to-first;  redo = apply them first-to-last
```

The score and move counters live on the `Table` beside the piles, so undo covers them too and can't miss a field. `DealStep` remembers the faces it overwrote, and `CounterStep` remembers the delta it actually applied after the score floor clamped it. Undo is exact even in these corner cases. The property test proves it: 40 deals × 200 random legal moves, then undo everything, gives the opening deal byte for byte.

### Klondike assists

- **Safe auto-move** (the Windows Solitaire/Aisleriot rule): a card goes home on its own only when no tableau card could still need it. Aces and twos always qualify. A red 5 waits until both black foundations reach 4, because until then a black 4 might want to sit on it.
- **Double-click** (`AutoMove`): send the top card home if it fits, otherwise move the longest run that fits, preferring a built column to an empty one and skipping moves that change nothing.
- **Hints**: a greedy rating of every legal move. Cards going home rate highest, then revealing hidden cards (deepest column first), then playing the waste, then emptying a column only if a King is waiting and no column is free, then drawing. Every hinted move makes progress, so following hints never loops. The bot is "always take the hint" plus a stop rule for a stock that cycles without progress.
- **Auto-complete**: once nothing is hidden, cards fly home lowest-first at one per `AutoCompleteInterval`, driven by an accumulator in `Update(dt)`. One `Update(0.2)` and twenty `Update(0.01)`s give the same position (tested).

Measured with `cardgames stats --games 1000` (seeds 1–1000, about 7 ms per game):

| Variant | Greedy hint bot wins |
|---|---|
| Draw 1, unlimited redeals | 34.5 % |
| Draw 3, unlimited redeals | 11.2 % |

## Software engineering concepts

- **Command pattern at two levels:** `KlondikeMove` is a move as data, used by hints, the bot and `Apply`. `ITableStep` is a change as an object that can apply and revert itself. Games are written once against steps, and undo/redo is generic (`UndoHistory` has no Klondike code).
- **Transactions:** `TurnRecorder` applies steps as the action runs. If anything throws halfway, `Rollback` reverts what was done, so a turn is all-or-nothing (tested with a step that fails mid-turn).
- **Separation of mechanism and policy:** `Pile` and `Table` know nothing about rules. `KlondikeRules` holds pure placement functions. `KlondikeGame` checks legality and builds turns. `KlondikeView` (in the CLI) only reads `IReadOnlyPile`s.
- **Reuse proven by a second game:** `WarGame` uses `Deck`, `Hand` and `Pile` unchanged and adds about 100 lines of rules.
- **Illegal moves are values, not exceptions:** `Move` returns `MoveResult` with a reason the player can read ("5H can't go on 6D: it needs an opposite-colour card one rank higher"). Exceptions are kept for programmer errors: unknown piles, zero counts, a bad `dt`, impossible positions in `FromTable`.
- **Fail fast on construction:** `KlondikeOptions.Validate` rejects draw-2 or negative limits, and `FromTable` rejects positions that can't happen (duplicate cards, a face-up stock, mixed-suit foundations, hidden cards above visible ones).
- **Injected time and randomness:** the game never reads a clock, and `Deal(IRandom)` takes a seeded PCG32 (checked against the reference vector). A deal number is a seed, as in "Microsoft deal #11982", and the bot's results replay exactly.
- **Testable positions:** tests build positions from strings like `"#9C 8D 7S"` (bottom to top, `#` = face down) through the same validating `FromTable` a save loader would use.
- **Trade-offs:**
  - *Inverse steps vs. snapshots:* each turn stores a few small step objects instead of copying 52 cards. The cost is that every step must be exactly reversible, and two of them capture state on `Apply` to do so. Snapshots would be simpler to write but cost memory per turn and can't describe what changed.
  - *String-named counters:* `"score"` and `"moves"` on the table keep the framework game-agnostic and make every counter undoable automatically. The cost is no compile-time checking of counter names, so games wrap them in typed properties (`KlondikeGame.Score`).
  - *Greedy hints vs. a solver:* the rating heuristic is instant and easy to explain, but it isn't a solver. It wins about a third of draw-1 deals, while expert or solver play wins far more. A solver (DFS over `LegalMoves` with fingerprint deduplication) would fit on top, but it's a project of its own.
  - *Auto-moves inside the turn:* this matches player expectations (one undo), but a player who wanted that 2♥ in the tableau must undo the whole action. That is why only provably safe cards are auto-moved, and the option can be turned off.
  - *Offline test harness:* see below. The same test files compile against real xUnit or a small in-repo stand-in.

## Architecture

```mermaid
flowchart LR
  subgraph Core["CardGames.Core (no I/O, no clock)"]
    direction TB
    Cards[Card · Deck · Pcg32] --> Piles[Pile · Hand · Table]
    Piles --> Steps[ITableStep: Move · Deal · Flip · Counter]
    Steps --> Recorder[TurnRecorder] --> History[UndoHistory]
    Rules[KlondikeRules] --> Game[KlondikeGame]
    Recorder --> Game
    History --> Game
    Game --> Bot[KlondikeBot]
    Piles --> War[WarGame]
  end
  subgraph Cli["CardGames.Cli"]
    Play[PlaySession: input + Stopwatch → Update dt] --> View[KlondikeView: text renderer]
  end
  Play --> Game
  View -. IReadOnlyPile .-> Game
  Tests[CardGames.Core.Tests] --> Core
```

## Build, run, and test

```bash
# install: .NET 8 SDK. Core and CLI have no NuGet dependencies.

# run
dotnet run --project src/CardGames.Cli -- play --seed 4               # interactive; ? for help
dotnet run --project src/CardGames.Cli -- play --draw 3 --redeals 2   # Vegas-style limits
dotnet run --project src/CardGames.Cli -- demo --seed 4 --delay 150   # watch the bot win deal 4
dotnet run --project src/CardGames.Cli -- stats --games 1000 --draw 3 # win-rate benchmark
dotnet run --project src/CardGames.Cli -- war --seed 3

# test (123 tests)
dotnet test tests/CardGames.Core.Tests

# test without NuGet access: same test files, in-repo xUnit stand-in
OfflineHarness=true dotnet run --project tests/CardGames.Core.Tests
OfflineHarness=true dotnet run --project tests/CardGames.Core.Tests -- Undo   # filter by name
```

In a sandbox where even the NuGet service index is unreachable, add `-p:RestoreSources=<an empty folder>` to the build/run commands so restore stays offline. The CLI exits with 0 on success and 2 on bad arguments.

**What was verified for this commit:** the core, the CLI and the full suite (123 tests) were built with warnings-as-errors and run with the offline harness on .NET 8.0 in a Linux sandbox without NuGet access. `play` (scripted input), `demo`, `stats` and `war` were run end to end. `dotnet test` with the real xUnit packages needs a machine with NuGet access.

## Project structure

```
CardGameFramework.sln
Directory.Build.props                 shared: net8.0, nullable, C# 12
src/CardGames.Core/
  Cards/Card.cs                       Card, Rank, Suit, colour, "TH"-style codes
  Cards/Deck.cs                       standard deck, Fisher–Yates shuffle
  Randomness/Pcg32.cs                 IRandom + seeded PCG32
  Piles/PileId.cs  Pile.cs  Hand.cs   piles with face state; player hands
  Piles/Table.cs                      piles + counters, canonical fingerprint
  Undo/TableSteps.cs                  Move, Deal, FlipTop, Counter steps
  Undo/TurnRecorder.cs                transactional turn building + rollback
  Undo/UndoHistory.cs                 undo/redo stacks with optional capacity
  Klondike/KlondikePiles.cs           pile ids and names (s, w, f1–f4, t1–t7)
  Klondike/KlondikeRules.cs           pure placement rules + safe auto-move test
  Klondike/KlondikeOptions.cs         draw count, redeal limit, scoring, tuning
  Klondike/KlondikeMove.cs            moves as data, MoveResult
  Klondike/KlondikeGame.cs            legality, turns, assists, hints, Update(dt)
  Klondike/KlondikeBot.cs             hint-following player
  War/WarGame.cs                      second game on the same framework
src/CardGames.Cli/
  Program.cs  CliArgs.cs              commands and validated options
  PlaySession.cs                      interactive loop; the only real clock
  KlondikeView.cs                     text renderer (ANSI colour when on a terminal)
tests/CardGames.Core.Tests/
  Layout.cs                           position builder from "#9C 8D 7S" strings
  CardAndDeckTests  PileAndHandTests  UndoFrameworkTests
  KlondikeSetupTests  KlondikeRulesTests  KlondikeMoveTests
  KlondikeAssistTests                 undo, auto-move, double-click, auto-complete, hints
  KlondikePropertyTests               random play invariants, undo-to-deal, bot checks
  WarTests
  OfflineHarness/                     xUnit stand-in for machines without NuGet
```

## Possible extensions

- **Solver:** DFS or A* over `LegalMoves` with `Fingerprint` deduplication to find out whether a deal is winnable, and a "winnable deals only" mode.
- **More games on the framework:** FreeCell (supermove capacity from free cells and empty columns), Spider (multi-deck, suit runs), Golf. Each needs only rules and pile ids.
- **Save/resume:** serialize the `Table` (piles + counters) plus the seed, and rebuild through `FromTable`. The undo log can be stored as `KlondikeMove`s and replayed.
- **Graphical front end:** MonoGame or a browser renderer that reads `IReadOnlyPile` and tweens cards between pile positions when a turn's `MoveStep`s are applied.
- **Vegas scoring and timed bonus:** a `KlondikeScoring` preset with −52 to start and +5 per card home, plus a time bonus from `ElapsedSeconds`.
