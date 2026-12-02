# 022 — Local High Score Service

> A persistent arcade leaderboard behind a small REST API: strict validation, cheap anti-cheat checks, deterministic tie-breaking and crash-safe saves, in standard-library Go.

**Stack:** Go · **Level:** Starter · **Track:** Foundations

## What it is

`highscored` is a local leaderboard server a game can post scores to. It keeps several named boards (`arcade`, `daily-2026-12-02`, `level-3`), one personal best per player, capped at a configurable size, and saves them to a JSON file after every change.

```
$ curl -s -XPOST localhost:8080/v1/boards/arcade/scores -H 'Content-Type: application/json' \
       -d '{"player":"Ace","score":48200,"runMs":184000}'
{"outcome":"new_entry","entry":{"rank":1,"player":"Ace","score":48200,"runMs":184000,"achievedAt":"2026-12-02T21:00:49.439Z"}}

$ curl -s -XPOST ... -d '{"player":"Nova","score":48200,"runMs":201000}'      # same score, later
{"outcome":"new_entry","entry":{"rank":2,"player":"Nova", ...}}

$ curl -s -XPOST ... -d '{"player":"ace","score":51000,"runMs":190000}'       # case-insensitive personal best
{"outcome":"improved","entry":{"rank":1,"player":"ace","score":51000, ...}}

$ curl -s -XPOST ... -d '{"player":"<x>","score":9000000,"runMs":3000}'
{"error":{"code":"validation_failed","message":"submission is invalid","details":[
  {"field":"player","message":"must not contain '<'; use letters, digits, spaces, '_', '-' or '.'"},
  {"field":"score","message":"3000000 points per second exceeds the plausible maximum of 5000"}]}}

$ curl -s 'localhost:8080/v1/boards/arcade/scores?limit=5'
{"board":"arcade","entries":[{"rank":1,"player":"ace","score":51000,...},{"rank":2,"player":"Nova","score":48200,...}],"limit":5,"offset":0,"total":2}
```

### API

| Method & path | Result |
|---|---|
| `GET /healthz` | `{"status":"ok"}` |
| `GET /v1/boards` | Every board with its entry count |
| `GET /v1/boards/{board}/scores?offset=0&limit=10` | One page of a board (`limit` 1–100) |
| `POST /v1/boards/{board}/scores` | Submit `{"player","score","runMs"}`. **201** if the board changed (`new_entry`, `improved`), **200** if the score was valid but changed nothing (`not_improved`, `below_cutoff`) |
| `GET /v1/boards/{board}/players/{player}` | A player's rank and best entry (case-insensitive) |

Errors are always `{"error":{"code","message","details?"}}`: 400 malformed JSON, unknown fields or bad query, 404 unknown board or player, 409 board limit reached, 413 body over 4 KiB, 415 not JSON, 422 validation failed (with every problem listed), 500 storage failure (details logged, never sent to the client).

## Gaming technique: the leaderboard

High score tables are as old as arcades, and they look trivial, but a few decisions make the difference between a table players trust and one they don't.

**Personal bests, not a log.** Storing every run lets one dedicated player fill the whole table. Most games show one row per player, so a new submission only counts if it *beats* that player's best. Names are matched case-insensitively and with whitespace collapsed, so `ACE`, `ace` and ` Ace ` are one player. The latest spelling is shown.

**Tie-breaking must be total and explainable.** When two players post `48200`, someone has to be first, every time, on every server. The order here is:

1. Higher score.
2. Earlier `achievedAt`. You have to *beat* a score to pass it, not match it. Classic arcade machines behave the same way: matching a score puts you below it. That's also why matching your own best is `not_improved`: replacing the entry would push you down.
3. Lower sequence number, assigned on insertion. This settles the rare identical timestamp, so `ranksAbove` is a strict total order and two entries never compare equal.

Other games pick differently. Speedruns rank equal times by date, and some puzzle games break ties by fewest moves or shortest run. The comparator is one function, so changing the policy is a one-line edit.

**A capacity with a cutoff.** A board keeps its top *N*. Once it's full, a new score must beat the last entry, and inserting one evicts the bottom entry. The property test relies on a neat fact: **the cutoff never goes down**, because entries are only ever replaced by better ones. So a player whose best was evicted can't sneak back in with a worse score, and the board always equals "every player's first best, sorted, top *N*" without remembering evicted rows.

**Validation and cheap anti-cheat.** Never trust the client. Names are 3–16 runes of letters, digits, spaces, `_`, `-` and `.`, with at least one letter or digit. That blocks markup, control characters and invisible names, and still allows `Zoë` and `玩家一`. Scores are bounded, and runs must last at least a second. A **points-per-second plausibility check** rejects a million points in three seconds. It won't stop a careful cheater (nothing client-side can; real games use server-side replays or signed sessions), but it filters out the crude edits that make up most fake scores.

## Software engineering concepts

- **Functional core, imperative shell.** `core/leaderboard` is pure: no I/O, no locks, no clock. `Board.Submit(s, at)` takes the time as a parameter. `internal/service` adds the clock, locking and persistence, and `internal/httpapi` adds HTTP. All the ranking rules can be tested with plain values, and the 25-seed property test runs in milliseconds.
- **Dependency injection.** The service takes a `Store` interface and a `Clock` func. Tests use an in-memory store whose saves can be made to fail, and a fake clock that ticks one second per call. The property test and benchmark drive the core with seeded `math/rand/v2` PCG generators, so every run is reproducible.
- **Sorted slice + index map.** Entries live in a slice kept sorted by `ranksAbove`. Binary search finds insert positions in O(log n), and the insert itself is an O(n) `copy`. A `map[playerKey]Entry` finds a player's best in O(1), and because the order is total, binary-searching for that exact entry gives its rank. *Trade-off:* a balanced tree or skip list makes inserts O(log n), but for boards of hundreds to thousands of rows the contiguous slice is faster and much simpler. The benchmark below shows where that starts to change.
- **Validation as data.** `Rules.Check` collects *every* problem into a `*ValidationError` of `{field, message}` pairs instead of stopping at the first. The HTTP layer forwards them as-is, so a client fixes its request in one round trip.
- **Errors mapped in one place.** The service returns sentinel errors (`ErrUnknownBoard`, `ErrBoardLimit`, ...) and the handler maps them to status codes in a single `switch`. Unknown errors become a generic 500 and are logged, so file paths and OS errors never reach clients.
- **Crash-safe, versioned persistence.** `storage.File` writes to a temp file in the same directory, `fsync`s it, and `rename`s it over the old file, so a crash leaves the old file or the new one, never half of each. The on-disk types are separate from the core's and carry a `version`, so the core can change without breaking saved data. On load, the data is treated as untrusted: `leaderboard.Restore` re-validates names, rejects duplicate players and sequence numbers, re-sorts, and trims to the *current* capacity.
- **Write-then-commit with rollback.** The service snapshots the board, applies the submission, then saves. If the save fails, the board is restored, so memory never reports a score the disk doesn't hold. *Trade-off:* the whole file is rewritten on every accepted score. That is simple and fine for a local service where scores arrive at human pace, but a busy online game would use an append-only log or SQLite.
- **Concurrency.** One `sync.RWMutex` guards all boards: reads share the lock and submissions take it exclusively. `TestConcurrentSubmits` hammers it from eight goroutines under `-race`. *Trade-off:* per-board locks would let boards proceed in parallel, but saves write every board anyway, so a single lock keeps it simple and correct.
- **Defensive HTTP.** Strict decoding (unknown fields rejected, a single object only, 4 KiB `MaxBytesReader`), pointer fields to tell a missing `score` from `0`, overflow-safe millisecond conversion, server timeouts against slow clients, `Cache-Control: no-store`, and graceful shutdown on Ctrl-C. Board names are restricted to `[a-z0-9-]{1,32}`, and `-max-boards` stops clients from creating boards without limit.
- **Localhost only.** There's no authentication, so `highscored` refuses to bind to anything but a loopback address.

## Architecture

```mermaid
flowchart LR
  Game[Game client] -- JSON over HTTP --> API[internal/httpapi<br/>decode, validate shape,<br/>map errors to statuses]
  API --> Svc[internal/service<br/>RWMutex, clock, rollback]
  Svc --> Core[core/leaderboard<br/>Rules.Check · Board.Submit<br/>ranking · capacity]
  Svc -- Store interface --> File[internal/storage<br/>versioned JSON,<br/>atomic rename]
  Clock[(Clock func)] --> Svc
```

```
POST /scores ─▶ decode ─▶ Service.Submit ─▶ Board.Submit(sub, now)
                                │              ├─ Rules.Check      → 422 on failure
                                │              ├─ not a new best   → 200 not_improved
                                │              ├─ misses cutoff    → 200 below_cutoff
                                │              └─ insert / evict   → changed
                                └─ changed? ─▶ Store.Save ─ ok ──▶ 201
                                                         └ fail ─▶ rollback, 500
```

## Build, run, and test

Requires Go 1.22 or newer. Only the standard library is used.

```bash
cd projects/022-local-high-score-service

# run (listens on 127.0.0.1:8080, saves to data/scores.json)
go run ./cmd/highscored
go run ./cmd/highscored -addr 127.0.0.1:9000 -data /tmp/scores.json -capacity 10 -max-boards 4

# test (the race detector needs cgo; drop -race if it isn't available)
go test -race ./...

# benchmark inserts at different board sizes
go test -run '^$' -bench . ./core/leaderboard
```

Benchmark on the build machine (random players and scores, so most submissions insert or evict):

```
BenchmarkSubmit/capacity=100      303 ns/op
BenchmarkSubmit/capacity=1000     358 ns/op
BenchmarkSubmit/capacity=10000   2123 ns/op
```

At 10,000 entries the O(n) slice shift starts to show, but a submission still costs about 2 µs, far below the cost of the file write that follows it.

## Project structure

```
022-local-high-score-service/
├── go.mod
├── cmd/highscored/          # flags, loopback check, server lifecycle
│   ├── main.go
│   └── main_test.go
├── core/leaderboard/        # pure domain logic, no I/O
│   ├── rules.go             # Rules + config validation
│   ├── validate.go          # Submission checks, name normalization, board names
│   ├── board.go             # Board, ranking order, Submit/Top/Standing
│   ├── snapshot.go          # Snapshot / Restore for persistence
│   ├── board_test.go
│   ├── validate_test.go
│   ├── snapshot_test.go
│   └── property_test.go     # seeded reference-model test + benchmark
└── internal/
    ├── service/             # locking, clock, save-or-rollback
    ├── storage/             # versioned JSON file with atomic writes
    └── httpapi/             # REST handlers, strict decoding, error mapping
```

## Possible extensions

- **Time-windowed boards:** daily, weekly and all-time boards fed by one submission, with the window computed from the injected clock.
- **Signed submissions:** an HMAC over the run's seed, input log and score, verified on the server by replaying the run in the deterministic simulation from project 005.
- **Rank-around-me:** return the five entries above and below a player, which is what most in-game leaderboard screens show.
- **Unicode normalization:** NFC-normalize names and block confusable characters (`golang.org/x/text`), so `Zoë` typed two different ways is one player.
- **SQLite or append-only log storage** behind the same `Store` interface, to avoid rewriting the whole file on each score.
- **Per-client rate limiting** with a token bucket, plus an admin endpoint for removing cheated scores.
