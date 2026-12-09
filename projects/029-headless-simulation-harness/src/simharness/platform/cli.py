"""Command-line front end: argument parsing, files, the wall clock and exit codes.

Exit codes are designed for CI: ``run`` exits 1 when it finds a bug (or, with
``--strict``, any balance warning), ``replay`` exits 1 when a saved failure
still fails, and every command exits 2 on bad input.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import TextIO

from ..core.duel import DEFAULT_RULESET, DuelGame, GreedyAgent, RosterError, ruleset_from_dict
from ..core.harness import (
    Agent,
    CorpusError,
    FailureCase,
    MatchJob,
    RandomAgent,
    Severity,
    SimConfig,
    analyze,
    corpus_from_dict,
    corpus_to_dict,
    format_report,
    merge,
    plan_matches,
    report_to_dict,
    run_match,
    run_simulation,
    summarize,
)
from .executors import make_executor

AGENTS: dict[str, Callable[[], Agent]] = {"greedy": GreedyAgent, "random": RandomAgent}


class UsageError(Exception):
    """Bad user input: reported as a message with exit code 2."""


def _agents(spec: str) -> tuple[Agent, Agent]:
    names = [n.strip() for n in spec.split(",")]
    if len(names) == 1:
        names *= 2
    if len(names) != 2 or any(n not in AGENTS for n in names):
        raise UsageError(f"--agents must be one or two of {sorted(AGENTS)}, comma-separated (got {spec!r})")
    return AGENTS[names[0]](), AGENTS[names[1]]()


def _game(roster_path: str | None) -> DuelGame:
    if roster_path is None:
        return DuelGame(DEFAULT_RULESET)
    try:
        data = json.loads(Path(roster_path).read_text(encoding="utf-8"))
        return DuelGame(ruleset_from_dict(data))
    except OSError as exc:
        raise UsageError(f"cannot read roster {roster_path}: {exc.strerror}") from None
    except json.JSONDecodeError as exc:
        raise UsageError(f"roster {roster_path} is not valid JSON: {exc}") from None
    except RosterError as exc:
        raise UsageError(f"invalid roster {roster_path}: {exc}") from None


def _lineup(spec: str, game: DuelGame) -> tuple[str, str]:
    names = [n.strip() for n in spec.split(",")]
    if len(names) != 2 or any(n not in game.roster for n in names):
        raise UsageError(f"--lineup must be two of {list(game.roster)}, comma-separated (got {spec!r})")
    return names[0], names[1]


def _read_corpus(path: Path) -> list[FailureCase]:
    try:
        return corpus_from_dict(json.loads(path.read_text(encoding="utf-8")))
    except OSError as exc:
        raise UsageError(f"cannot read corpus {path}: {exc.strerror}") from None
    except (json.JSONDecodeError, CorpusError) as exc:
        raise UsageError(f"invalid corpus {path}: {exc}") from None


def _write_json(path: Path, data: object) -> None:
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def cmd_run(args: argparse.Namespace, out: TextIO, clock: Callable[[], float]) -> int:
    game = _game(args.roster)
    agents = _agents(args.agents)
    try:
        config = SimConfig(
            master_seed=args.seed,
            matches_per_pairing=args.matches,
            max_turns=args.max_turns,
            include_mirrors=not args.no_mirrors,
        )
        entrants = [e.strip() for e in args.heroes.split(",")] if args.heroes else list(game.entrants())
        jobs = plan_matches(game, entrants, agents, config)
    except ValueError as exc:
        raise UsageError(str(exc)) from None

    run = run_simulation(jobs, config, make_executor(args.workers), clock)
    summary = summarize(run.results)
    findings = analyze(summary, {e: game.action_labels(e) for e in entrants})
    names = (agents[0].name, agents[1].name)
    print(format_report(run, summary, findings, names), file=out)

    if args.json:
        _write_json(Path(args.json), report_to_dict(run, summary, findings, names))
        print(f"\nWrote report to {args.json}", file=out)
    if args.corpus and summary.failures:
        path = Path(args.corpus)
        existing = _read_corpus(path) if path.exists() else []
        cases = merge(existing, (FailureCase.from_result(r, config.max_turns) for r in summary.failures))
        _write_json(path, corpus_to_dict(cases))
        print(f"Saved {len(cases) - len(existing)} new failure(s) to {path} ({len(cases)} total)", file=out)

    bugs = any(f.severity is Severity.BUG for f in findings)
    return 1 if bugs or (args.strict and findings) else 0


def _replay(case: FailureCase, game: DuelGame, trace: bool) -> MatchJob:
    agents = _agents(",".join(case.agents))
    return MatchJob(
        index=0,
        seed=case.seed,
        lineup=case.lineup,
        game=game,
        agents=agents,
        max_turns=case.max_turns,
        record_trace=trace,
    )


def cmd_repro(args: argparse.Namespace, out: TextIO, clock: Callable[[], float]) -> int:
    game = _game(args.roster)
    agents = _agents(args.agents)
    job = MatchJob(
        index=0,
        seed=args.match_seed,
        lineup=_lineup(args.lineup, game),
        game=game,
        agents=agents,
        max_turns=args.max_turns,
        record_trace=True,
    )
    result = run_match(job)
    print(f"Match seed {result.seed}: {result.lineup[0]} (seat 0) vs {result.lineup[1]} (seat 1)", file=out)
    for line in result.trace:
        print(f"  {line}", file=out)
    verdict = result.outcome.value
    if result.winner_name:
        verdict += f": {result.winner_name} (seat {result.winner}) after {result.turns} turns"
    if result.detail:
        verdict += f": {result.detail}"
    print(f"Outcome: {verdict}", file=out)
    return 1 if result.outcome.is_bug else 0


def cmd_replay(args: argparse.Namespace, out: TextIO, clock: Callable[[], float]) -> int:
    game = _game(args.roster)
    cases = _read_corpus(Path(args.corpus))
    still_failing = 0
    for case in cases:
        try:
            result = run_match(_replay(case, game, trace=False))
        except UsageError as exc:
            raise UsageError(f"corpus case seed {case.seed}: {exc}") from None
        status = "FAIL" if result.outcome.is_bug else "fixed"
        still_failing += result.outcome.is_bug
        print(
            f"  [{status}] seed {case.seed} {case.lineup[0]} vs {case.lineup[1]}: {result.outcome.value} "
            f"(was {case.outcome.value})",
            file=out,
        )
    print(f"{len(cases) - still_failing}/{len(cases)} saved failure(s) no longer reproduce", file=out)
    return 1 if still_failing else 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="simharness", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    def common(p: argparse.ArgumentParser) -> None:
        p.add_argument("--roster", help="JSON ruleset to test instead of the built-in roster")

    run = sub.add_parser("run", help="simulate every pairing and report bugs and balance")
    common(run)
    run.add_argument("--seed", type=int, default=1, help="master seed (default 1)")
    run.add_argument("--matches", type=int, default=200, help="matches per ordered pairing (default 200)")
    run.add_argument("--max-turns", type=int, default=200, help="turn cap before a match is a stalemate")
    run.add_argument("--agents", default="greedy", help="agent for both seats, or 'seat0,seat1'")
    run.add_argument("--heroes", help="comma-separated subset of heroes to include")
    run.add_argument("--no-mirrors", action="store_true", help="skip hero-vs-itself pairings")
    run.add_argument("--workers", type=int, default=os.cpu_count() or 1, help="processes (1 = serial)")
    run.add_argument("--json", help="also write the full report to this JSON file")
    run.add_argument("--corpus", help="append failing matches to this regression corpus")
    run.add_argument("--strict", action="store_true", help="exit 1 on balance warnings too")
    run.set_defaults(handler=cmd_run)

    repro = sub.add_parser("repro", help="replay one match with a full turn-by-turn trace")
    common(repro)
    repro.add_argument("--match-seed", type=int, required=True, help="the match seed from a report")
    repro.add_argument("--lineup", required=True, help="'Seat0Hero,Seat1Hero'")
    repro.add_argument("--agents", default="greedy")
    repro.add_argument("--max-turns", type=int, default=200)
    repro.set_defaults(handler=cmd_repro)

    replay = sub.add_parser("replay", help="re-run every case in a regression corpus")
    common(replay)
    replay.add_argument("corpus", help="corpus JSON written by 'run --corpus'")
    replay.set_defaults(handler=cmd_replay)
    return parser


def main(
    argv: Sequence[str] | None = None,
    out: TextIO = sys.stdout,
    clock: Callable[[], float] = time.perf_counter,
) -> int:
    args = build_parser().parse_args(argv)
    if getattr(args, "workers", 1) < 1:
        print("error: --workers must be at least 1", file=sys.stderr)
        return 2
    try:
        return args.handler(args, out, clock)
    except UsageError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
