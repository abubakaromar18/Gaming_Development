# 025 — Turn-Based Game Core

> Connect Four on a reusable turn-based core: a turn manager that runs inside a real-time loop, last-move win detection, and pluggable human, random, and negamax AI players that plug into the same seat.

**Stack:** Python · **Level:** Starter · **Track:** Foundations

## What it is

A terminal Connect Four with no third-party dependencies, built so that the parts any turn-based game needs (turn order, a turn clock, undo, resignation, player seats) are separate from the parts that are specific to Connect Four (the board and its win rule).

```
Seed 42 · Human Red (X) vs AI Yellow (depth 5) (O)
   1  2  3  4  5  6  7
 | .  .  .  .  .  .  . |
 ...
 | X  .  .  .  .  .  . |
 | X  .  .  O  .  .  . |
 +---------------------+
Human Red (X) [30s left] > 2
...
AI Yellow (depth 5) (O) plays column 3.
AI Yellow (depth 5) (O) wins with 4 in a row!
   1  2  3  4  5  6  7
 | .  .  .  .  .  .  . |
 | .  .  .  .  .  .  . |
 | .  .  .  .  .  .  . |
 | .  .  .  .  .  .  . |
 | X  .  .  .  .  .  . |
 | X  X [O][O][O][O] X |
 +---------------------+
```

The winning line is bracketed. Any seat can be `human`, `random` or `ai`, so the same binary does hot-seat play, human vs computer, and computer-only tournaments.

## Gaming technique

**A turn-based game still runs in a real-time loop.** The screen redraws, the clock ticks and animations play while a player thinks. `TurnManager.update(dt)` is the bridge between the two. Each frame it:

1. **Polls the current seat.** Every player implements `choose_move(game) -> column | None`, and `None` means "not yet". A human seat returns `None` until the UI has `submit()`ted a click. An AI answers on the first poll. The manager treats both the same way and never blocks.
2. **Applies at most one move.** Even when both seats are AIs that answer instantly, one move per `update` gives the renderer a frame to start a drop animation. It also stops an AI-vs-AI game from finishing inside a single frame.
3. **Validates through the rules.** An illegal choice (a full column, a column that doesn't exist) becomes a `MoveRejected` event, not an exception. A mis-click is normal in a game, not a crash.
4. **Runs the turn clock.** With a `time_limit`, an idle seat gets a `TurnTimedOut`. Under the `RANDOM_MOVE` policy (the casual or online-lobby convention) the manager plays a seeded random legal move for them. Under `FORFEIT` (the tournament-clock convention) they lose. A move that arrives on the same frame the clock expires counts, because the player is polled before the clock is checked.
5. **Publishes events.** `TurnStarted`, `MovePlayed`, `MoveRejected`, `TurnTimedOut`, `MovesUndone` and `GameEnded` go to subscribers and are also returned from the call. The presentation layer only reacts to events. It never asks the rules "did something change?".

**Takebacks** are what "undo" means in a turn-based game. `takeback(seat)` rewinds until it is that seat's turn again, undoing at least one ply. Against an AI that has already replied, that is two plies (the AI's reply and your move). In hot-seat play it is one. Queued clicks are cleared, so a stale input can't replay the move you just took back. A forfeit can't be taken back, because it isn't a board event.

**Win detection only looks at the last move.** A new line of four has to pass through the disc that was just dropped. So instead of rescanning all 69 possible lines on the board, `Board.winning_line` walks outwards from that one cell in four directions and counts matching neighbours on each side. That is O(connect) per move. A test plays 900 random games on three board shapes and checks the incremental answer against a brute-force full-board scan after every move.

**The AI is negamax with alpha-beta pruning.** Minimax assumes both sides play their best. Negamax writes minimax as a single function: in a zero-sum game my score is minus my opponent's, so the function negates the child's score instead of switching between "max" and "min" code. Alpha-beta pruning stops searching a branch once it can't change the decision. Trying centre columns first (they join the most lines) makes those cut-offs come early:

| Depth | Nodes searched (opening position) | Full tree |
|------:|----------------------------------:|----------:|
| 4 | 179 | 2,800 |
| 5 | 563 | 19,607 |
| 6 | 2,450 | 137,256 |
| 7 | 4,897 | 960,799 |

At the depth limit, a **window heuristic** scores the position. It slides a window of four cells over every line. A window that holds discs of both colours can never become a line, so it scores 0. A window only one side occupies scores more the closer it is to complete, and discs in the centre column get a bonus. A won position scores `WIN_SCORE - ply`, so the AI takes the quickest win and drags out a loss for as long as possible. When several columns tie, a seeded RNG picks one, so games vary but any game can be replayed exactly from its seed. On a 4×4 Connect Three board the search is deep enough to *prove* a forced first-player win, and a test checks that.

The same shape appears in shipped games. Turn-based strategy games (Civilization, XCOM, Into the Breach) put a turn manager over a real-time engine. Online board and card games add turn timers with auto-play or forfeit. Chess engines and Connect Four solvers are built on negamax with alpha-beta and move ordering.

## Software engineering concepts

- **Separation of rules, flow and decisions.** `Game` owns the *rules* (legality, outcome, undo). `TurnManager` owns the *flow* (whose turn it is, the clock, events). Players own *decisions*. None of them knows how anything is drawn. Turning this into Tic-Tac-Toe or Othello would mean replacing `Board` and `Game`. The turn manager and the player protocol would stay the same.
- **Strategy pattern via a `Protocol`.** `Player` is a structural `typing.Protocol` (`runtime_checkable`, so the manager rejects a seat that doesn't fit). A seat changes from human to AI with a constructor argument, and a new kind of player (a network peer, a replay file) needs no changes to the core.
- **Observer / event stream.** `subscribe()` returns an unsubscribe function. Events are frozen dataclasses, so a replay is just a list of them, and tests assert on exact event sequences.
- **Polling instead of blocking.** Input is queued (`HumanPlayer.submit`) and consumed on the manager's next poll, so the core never waits on I/O. The CLI has to block on `input()`, so after each line it first catches the clock up with the real elapsed time. If the turn expired while the player was typing, the timeout wins and the late input is dropped.
- **Defensive copies at trust boundaries.** Players get `game.copy()`, so an AI can search with `play`/`undo` on its own copy, and a buggy or malicious player can't sneak a move into the real game. A test has a "cheater" player try exactly that.
- **Determinism.** Time comes in as `dt` and randomness as an injected `random.Random`. The CLI derives an independent RNG per consumer from one master seed (`Random(f"{seed}:RED")`), so adding a random call to one player can't shift another player's choices. The seed is printed so any game can be replayed.
- **Typed errors.** `ConfigError`, `IllegalMoveError` and `GameOverError` all derive from `GameError`. The CLI maps them to messages and exit codes.

**Trade-offs**
- *Mutable board with undo vs. immutable states.* `play`/`undo` on one board means a search allocates almost nothing, which matters in Python. The cost is that every search has to undo exactly what it played, and a missed undo silently corrupts the position. A test checks that a search leaves the game unchanged. Immutable states would be simpler to reason about but would copy 42 cells per node.
- *Column lists vs. bitboards.* Two 64-bit bitboards make win checks a few shifts and ANDs and are the standard choice for serious solvers (project 026 does this for chess). Column lists are easier to read and fast enough for a depth 5–7 AI in pure Python.
- *Polling vs. callbacks or async for player input.* Polling fits a game loop that already runs every frame and keeps the core synchronous and deterministic. An `async` turn manager would fit a server better, but would make tests and replays depend on the scheduler.
- *Depth-limited search vs. a perfect solver.* Connect Four is solved (the first player wins), but a perfect solver needs transposition tables, iterative deepening and bitboards. A fixed-depth search with a heuristic is the right size for a Starter project, and its strength is adjustable.

## Architecture

```mermaid
flowchart LR
  subgraph platform [platform/: terminal shell]
    CLI[cli.py: argparse, stdin, wall clock, master seed]
    Render[render.py: board + event text]
  end
  subgraph core [core/: pure logic]
    TM[turns.py TurnManager] -->|play / undo / forfeit| Game[game.py Game rules]
    Game --> Board[board.py Board + win detection]
    TM -->|choose_move on game.copy| Players[players.py: Human / Random / Negamax]
    Players -. search .-> Game
  end
  CLI -->|update dt, submit, takeback, resign| TM
  TM -->|events| CLI
  CLI --> Render
  Render -->|reads| Board
```

```
            update(dt)
                │
   ┌────────────▼────────────┐   None   ┌──────────────┐
   │ poll current player     ├─────────►│ clock ≥ limit?├── no ──► wait for next frame
   └────────────┬────────────┘          └──────┬───────┘
          column│                          yes │ RANDOM_MOVE → play seeded random column
   ┌────────────▼────────────┐                 │ FORFEIT     → GameEnded(TIMEOUT)
   │ Game.play(column)       │── illegal ──► MoveRejected (turn continues)
   └────────────┬────────────┘
     MovePlayed │ → GameEnded (connect / draw)  or  TurnStarted (next seat, clock reset)
```

## Build, run, and test

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

connectfour                                         # you (X) vs depth-5 AI (O)
connectfour --red human --yellow human              # hot-seat
connectfour --depth 7 --first yellow                # stronger AI, AI moves first
connectfour --time-limit 15 --timeout forfeit       # tournament clock
connectfour --columns 9 --rows 7 --connect 5        # bigger variant
connectfour --seed 42                               # replay a specific game
connectfour --red ai --yellow random --games 20     # computer-only match, prints a tally

pytest                                              # 100 tests, about 2 s
```

In a game, type a column number to drop a disc, `u` to take back, `h` for a hint, `r` to resign, `?` for help.

Without installing: `PYTHONPATH=src python -m connectfour`.

## Project structure

```
src/connectfour/
├── core/
│   ├── errors.py    # GameError hierarchy
│   ├── board.py     # Disc, BoardConfig, Board: gravity drops, last-move win detection
│   ├── game.py      # Game rules: turn order, history, Outcome, undo, forfeit
│   ├── players.py   # Player protocol, HumanPlayer, RandomPlayer, NegamaxPlayer + evaluate()
│   └── turns.py     # TurnManager, TurnConfig, TimeoutPolicy, events
├── platform/
│   ├── render.py    # board and event text
│   └── cli.py       # argparse front end, interactive loop, match mode
└── __main__.py
tests/               # board, game (incl. brute-force cross-check), players/AI, turn manager, CLI
```

## Possible extensions

- **Transposition table and iterative deepening** so the AI can search to a fixed time budget instead of a fixed depth
- **Bitboard board** (two `int`s) with a benchmark against the column-list version
- **A second game on the same core** (Tic-Tac-Toe or Othello) to prove the turn manager is game-agnostic
- **Network seat:** a `Player` that receives moves from a localhost socket, reusing the event stream to keep clients in sync
- **Replays:** save the seed plus the event list, and play it back through the renderer
- **pygame front end** that animates `MovePlayed` drops and shows a countdown ring from `time_remaining`
