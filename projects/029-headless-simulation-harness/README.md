# 029 — Headless Simulation Harness

> Play thousands of seeded matches with no window and no player, turn every crash, broken rule and endless game into a one-command reproduction, and back every balance claim with a confidence interval.

**Stack:** Python · **Level:** Intermediate · **Track:** Foundations

## What it is

A game-agnostic test harness, plus a small game for it to test. **Arena Duel** is a data-driven 1v1 ability game with four heroes (Knight, Rogue, Mage, Cleric), energy costs, cooldowns, crits, shields, poison and stuns. The harness plays every pairing of heroes hundreds of times with scripted agents, checks the game's invariants after every action, and reports bugs and balance problems with the seeds needed to replay them.

This is what it said about the first version of the roster (`examples/roster_v1_launch.json`, 3,200 matches in 1.2 s):

```
Win rate vs other entrants (decisive games, 95% Wilson interval)
  Knight      96.6%  [95.4%, 97.5%]  n=1200
  Rogue       47.2%  [44.4%, 50.0%]  n=1200
  Mage        44.5%  [41.7%, 47.3%]  n=1200
  Cleric      11.8%  [10.0%, 13.7%]  n=1200

Matchups (row's win rate vs column)
            Cleric  Knight    Mage   Rogue
  Cleric         -      2%     12%     21%
  Knight       98%       -     94%     98%
  Mage         88%      6%       -     39%
  Rogue        79%      2%     61%       -

Seat 0 (moves first) wins  57.9%  [56.1%, 59.6%]  n=3000

Findings: 0 bug(s), 11 balance warning(s)
  [WARNING] entrant-strength: Knight looks overpowered: 96.6% [95.4%, 97.5%] over 1200 decisive games
  [WARNING] stalemate: Cleric vs Cleric: 200/200 games (100.0%) hit the turn cap. Reproduce: seed 2730099452597408804 (Cleric vs Cleric), ...
  [WARNING] seat-advantage: moving first is a significant advantage: seat 0 wins 57.9% [56.1%, 59.6%] over 3000 decisive games
  [WARNING] dead-content: Knight's Shield Wall is only 0.0% of 13316 actions
  ... (7 more)
```

And about the shipped roster, after tuning with the harness:

```
Simulated 3200 matches in 0.70s (4,564/s) · master seed 1 · agents greedy vs greedy · turn cap 200
Outcomes: win 3200

Win rate vs other entrants (decisive games, 95% Wilson interval)
  Knight      54.1%  [51.3%, 56.9%]  n=1200
  Cleric      52.5%  [49.7%, 55.3%]  n=1200
  Rogue       48.3%  [45.5%, 51.2%]  n=1200
  Mage        45.1%  [42.3%, 47.9%]  n=1200

Seat 0 (moves first) wins  52.4%  [50.6%, 54.1%]  n=3200
Match length (turns): mean 19.1 · median 17 · p95 38 · longest 46

Action usage
  Cleric     Drain Life 30% · Mend 26% · Judgement 20% · Smite 20% · Stunned 4%
  Knight     Shield Bash 34% · Cleave 32% · Strike 29% · Stunned 5%
  ...
Findings: 0 bug(s), 0 balance warning(s)
```

Any match from any report can be replayed turn by turn:

```
$ simharness repro --match-seed 42 --lineup Mage,Rogue
Match seed 42: Mage (seat 0) vs Rogue (seat 1)
  start  Mage 80/80hp 4en | Rogue 85/85hp 3en (shield 2)
  t1     seat 0 Frost Nova     -> Mage 80/80hp 0en | Rogue 81/85hp 6en (stunned)
  t2     seat 1 Stunned        -> Mage 80/80hp 3en | Rogue 81/85hp 6en
  t3     seat 0 Zap            -> Mage 80/80hp 3en | Rogue 71/85hp 6en
  ...
  t14    seat 1 Envenom        -> Mage 0/80hp 4en | Rogue 1/85hp 3en
Outcome: win: Rogue (seat 1) after 14 turns
```

## Gaming technique

**Headless simulation** means running the game's rules without rendering, audio, input or real time. Bots play each other as fast as the CPU allows, and the results are treated as data. Studios use it in two ways:

1. **Bug hunting (fuzzing the rules).** Random agents make moves no tester would make, so they reach strange states: empty energy pools, stacked statuses, 200-turn matches. After every action the harness asks the game to check its own **invariants** (hp within 0..max, cooldowns within 0..their limit, "a winner exists if and only if someone is dead"). Each match ends in one of seven outcomes, and four of them are bugs:

   | Outcome | Meaning | Bug? |
   |---|---|---|
   | `win`, `draw` | The game ended normally | no |
   | `stalemate` | Hit the turn cap: a degenerate or looping game | design problem |
   | `crash` | The rules or an agent raised an exception | yes |
   | `invariant` | The state broke one of the game's own rules | yes |
   | `stuck` | Not over, but nobody has a legal action | yes |
   | `illegal-action` | An agent returned an action that wasn't offered | yes |

   A crash is recorded, not raised, so one bad match can't abort a 10,000-match batch. Identical bugs are grouped by **symptom** (exception type and raising line, or the broken invariant with numbers replaced by `N`), so 400 copies of one crash read as one finding with three example seeds.

2. **Balance analysis.** Greedy agents play like reasonable new players, and the harness aggregates win rates per hero, per matchup and per seat, match lengths, and how often each ability is used. It flags:
   - **Overpowered or underpowered entrants:** overall win rate outside 50% ± 5%
   - **Hard counters:** one matchup outside 50% ± 20% (soft counters are normal in a hero game)
   - **First-mover advantage:** seat 0 outside 50% ± 5%
   - **Stalemates:** more than 1% of a matchup hitting the turn cap
   - **Dead content:** an ability used in under 3% of a hero's actions

**Why confidence intervals matter.** A warning fires only when the whole 95% Wilson interval lies outside the tolerance band, not when the point estimate does. Four wins out of five is 80%, but its interval is [38%, 96%], so it proves nothing (a test checks this). With 1,200 games, 54.1% has an interval of [51.3%, 56.9%], which still overlaps 45–55%, so the Knight in the shipped roster is within tolerance. The Wilson interval is used instead of the textbook `p ± 1.96·√(p(1−p)/n)` because it stays inside [0, 1] and behaves well near 0% and 100%, which is exactly where broken heroes live.

**Determinism is the whole trick.** Each match's seed is `SplitMix64(master seed, match index)`. Inside a match, the game's dice and each agent's choices get separate RNG streams derived from that seed, so a change in how an agent breaks ties can't shift the game's crit rolls. A match therefore plays identically whether it runs first or last, alone or on a worker process, and the report's seeds are reproduction recipes. A test runs the same plan serially and on a 3-process pool and checks the results are equal.

**What the harness caught while building this project.** The v1 roster gave the Knight a 96.6% win rate and a Cleric mirror that never ended (both Clerics out-heal each other's damage). Moving first won 57.9% of games. The first fix tried was a "coin" for the second player: two bonus starting energy. A parameter sweep showed it had *no effect at all*: regeneration at the start of seat 1's first turn refilled energy to the cap anyway, so the bonus was clamped away. That's the kind of design bug that survives playtesting. It was replaced by a small opening shield for seat 1, which absorbs part of the first mover's opener and expires on seat 1's first turn. The sweep also showed how jumpy balance is: Cleric went from 11% to 96% to 31% across three plausible-looking tweaks.

Shipped games do this at much larger scale. Card games (Hearthstone, Legends of Runeterra) simulate millions of games with bots before a balance patch. MOBA and fighting-game studios run headless servers for matchup data. Strategy games run AI-vs-AI soak tests overnight to catch desyncs and crashes, and roguelike developers fuzz seeds to find unwinnable generations.

## Software engineering concepts

- **Ports and adapters.** The harness depends on two small `typing.Protocol`s: `Game` (entrants, legal actions, apply, invariants, describe) and `Agent` (choose an action). Arena Duel is one adapter; the tests plug in two toy games, one perfectly fair and one with five bugs you can switch on (`crash`, `invariant`, `stuck`, `loop`, `draw`). The harness doesn't import the duel package at all.
- **Pure core, impure shell.** Planning, running, statistics, analysis, reports and the corpus format are pure functions over data. The CLI owns files, `sys.argv`, the wall clock, process pools and exit codes. Time is injected as a `clock` callable (used only for throughput), so the reports are testable down to the "in 2.50s" line.
- **Strategy pattern for execution.** `run_simulation` takes any object with `map(fn, items)`. `SerialExecutor` is for debugging and profiling; `ProcessExecutor` spreads chunked work over CPU cores (processes, not threads, because the work is pure-Python and CPU-bound and threads would serialize on the GIL). Results are sorted by match index afterwards, so output never depends on scheduling.
- **Errors as values.** `run_match` turns every failure mode into a `MatchResult` with an `Outcome`. This is one of the few places where `except Exception` is the right call: arbitrary crashes in the code under test *are* the data.
- **Data-driven design with validation at the boundary.** Heroes are JSON-shaped data validated into frozen dataclasses, with errors that name the field (`heroes[0].abilities[1].cost: must be between 0 and 6, got 99`). The validator also enforces a liveness rule: every hero needs a free, cooldown-free ability, so `stuck` is impossible by construction in a valid roster.
- **Regression corpus.** `run --corpus failures.json` saves each failing match's seed, lineup, agents and turn cap. `replay failures.json` re-runs them against the current rules and exits 1 if any still fail. The game itself isn't serialized, so a fix is checked against the live code.
- **CI-friendly exit codes.** `run` exits 1 on bugs (or on any warning with `--strict`), `replay` exits 1 on still-failing cases, and bad input exits 2 with a message.

**Trade-offs**
- *Greedy one-ply agents vs. search or learned agents.* Balance numbers are only as good as the agents producing them. One-ply greedy play runs about 5,000 matches a second on two cores and approximates a new player, but it under-values setup moves: it never used the v1 Knight's Shield Wall, partly because the ability was weak and partly because a shield's payoff comes a turn later. Experts would produce different numbers. Studios usually run several agent tiers and compare.
- *Statistical gating vs. fixed thresholds.* Requiring the whole interval outside the band avoids false alarms on small runs, but a small run also can't confirm a real 6% imbalance. More matches is the only fix, so `--matches` is a first-class knob.
- *Pairwise, ordered matchups vs. sampled lineups.* Playing every ordered pair `matches_per_pairing` times makes seat order cancel out of the matchup numbers and lets seat advantage be measured on its own. It grows as O(entrants²), which is fine for 4–20 heroes. A 300-card game would need sampled decks instead.
- *Invariants supplied by the game vs. generic checks.* Only the game knows what "valid" means, so `check_invariants` is part of the `Game` protocol. The cost is that a game with weak invariants gets weak bug detection; the harness can still catch crashes, dead ends and endless games without them.
- *Processes vs. a single process.* Pickling jobs and results costs something, so the pool roughly doubles throughput on two cores rather than achieving a perfect 2x, and tiny runs are faster serially. `--workers 1` is always available.

## Architecture

```mermaid
flowchart LR
  subgraph platform [platform/: impure shell]
    CLI[cli.py: argparse, files, clock, exit codes]
    Exec[executors.py: Serial / ProcessPool]
  end
  subgraph harness [core/harness/: game-agnostic]
    Plan[runner.py plan_matches] --> Jobs[(MatchJob list\nseed = SplitMix64 master, index)]
    Jobs --> Run[match.py run_match\ninvariants after every action]
    Run --> Results[(MatchResult list)]
    Results --> Stats[stats.py summarize\nWilson intervals]
    Stats --> Bal[balance.py analyze]
    Bal --> Report[report.py text / JSON]
    Results --> Corpus[corpus.py regression cases]
  end
  subgraph duel [core/duel/: the game under test]
    Heroes[heroes.py data + validation] --> Rules[rules.py DuelGame]
    Greedy[agents.py GreedyAgent]
  end
  CLI --> Plan
  CLI --> Exec
  Exec -->|map run_match| Run
  Run -->|Game protocol| Rules
  Run -->|Agent protocol| Greedy
  Report --> CLI
  Corpus <-->|JSON| CLI
```

```
run_match(job)                       seed ──┬─► stream 0: game dice
  new_match ─► check_invariants             ├─► stream 1: seat 0 agent
  loop:                                     └─► stream 2: seat 1 agent
    turns ≥ cap?        ─► STALEMATE
    no legal actions?   ─► STUCK
    agent.choose(...)   ─► not offered? ─► ILLEGAL
    game.apply(...)     ─► raised?      ─► CRASH   (type + file:line)
    check_invariants    ─► violated?    ─► INVARIANT (names the action)
  winner? ─► WIN : DRAW
```

## Build, run, and test

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

simharness run                                            # every pairing, 200 matches each, all cores
simharness run --roster examples/roster_v1_launch.json    # the untuned launch roster: 11 warnings
simharness run --agents random --matches 1000             # bug hunt with random play
simharness run --agents greedy,random                     # mixed agents (seat 0, seat 1)
simharness run --heroes Knight,Mage --no-mirrors          # a subset
simharness run --json report.json --corpus failures.json  # machine-readable report + regression corpus
simharness run --strict                                   # exit 1 on balance warnings too (for CI)
simharness repro --match-seed 42 --lineup Mage,Rogue      # replay one match with a full trace
simharness replay failures.json                           # re-check every saved failure

pytest                                                    # 89 tests, about 4 s
pytest -m "not slow"                                      # skip the 4,000-match soak tests
```

Without installing: `PYTHONPATH=src python -m simharness run`.

To balance your own roster, copy `examples/roster_v1_launch.json`, edit the numbers and pass it with `--roster`. Each hero needs `name`, `max_hp`, `max_energy`, `energy_regen`, `crit_percent` and `abilities`. Effect kinds are `damage`, `drain`, `heal`, `shield`, `poison` and `stun`. The optional `rules` object sets `crit_multiplier_percent` and `second_seat_shield`.

Throughput measured on a 2-core cloud container (Python 3.13), 8,000 matches: 2,931 matches/s serial, 5,528/s with 2 workers (greedy agents); 10,152/s with random agents.

## Project structure

```
src/simharness/
├── core/
│   ├── rng.py            # SplitMix64 seed derivation
│   ├── harness/          # game-agnostic
│   │   ├── game.py       # Game and Agent protocols
│   │   ├── agents.py     # RandomAgent
│   │   ├── match.py      # run_match, Outcome, MatchJob/MatchResult, symptoms
│   │   ├── runner.py     # SimConfig, plan_matches, run_simulation, Executor protocol
│   │   ├── stats.py      # Wilson interval, summarize, matchup/length stats
│   │   ├── balance.py    # analyze -> bug and balance findings
│   │   ├── corpus.py     # regression corpus format
│   │   └── report.py     # text and JSON reports
│   └── duel/             # Arena Duel, the game under test
│       ├── heroes.py     # data model, validation, default (tuned) roster
│       ├── rules.py      # DuelGame: turns, effects, invariants
│       └── agents.py     # GreedyAgent
├── platform/
│   ├── executors.py      # SerialExecutor, ProcessExecutor
│   └── cli.py            # run / repro / replay
└── __main__.py
examples/roster_v1_launch.json   # the untuned roster, kept as a "before"
tests/
├── toy_games.py          # CountdownGame with switchable bugs, CoinGame (fair), cheating agent
├── test_match.py         # every outcome, determinism, traces
├── test_runner.py        # planning, seeds, executors, serial == parallel
├── test_stats_and_balance.py
├── test_duel.py          # rules, roster validation, greedy agent
├── test_corpus_and_cli.py
└── test_soak.py          # 4,000-match runs: no bugs, tuned roster balanced
```

## Possible extensions

- **Automatic tuning:** wrap the harness in a search (coordinate descent or CMA-ES) over roster numbers that minimizes the largest deviation from 50%, with the findings as constraints
- **Test-case shrinking:** for a failing match, replay with a shorter turn cap or simpler agents to find the smallest reproduction, like property-based testing frameworks do
- **Stronger agents:** a Monte Carlo rollout or expectimax agent, and a report comparing balance across agent skill tiers
- **Sequential testing:** stop simulating a matchup as soon as its interval is clearly inside or outside the band, to spend CPU where the answer is uncertain
- **Desync detection:** run each match twice, or on two processes, and compare per-turn state hashes, the way lockstep multiplayer games find non-determinism
- **Trend tracking:** store JSON reports per commit and chart win rates over time to see which change moved a hero
