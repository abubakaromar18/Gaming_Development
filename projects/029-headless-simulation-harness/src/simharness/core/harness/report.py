"""Rendering a simulation as text (for people) or a dict (for JSON and CI)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict
from typing import Any

from .balance import Finding, Severity
from .match import Outcome
from .runner import SimulationRun
from .stats import Z_95, Proportion, Summary


def _pct(p: Proportion) -> str:
    low, high = p.interval(Z_95)
    return f"{p.rate:6.1%}  [{low:5.1%}, {high:5.1%}]  n={p.trials}"


def format_report(run: SimulationRun, summary: Summary, findings: Sequence[Finding], agents: Sequence[str]) -> str:
    cfg = run.config
    lines = [
        (
            f"Simulated {summary.total} matches in {run.elapsed_seconds:.2f}s "
            f"({run.matches_per_second:,.0f}/s) · master seed {cfg.master_seed} · "
            f"agents {agents[0]} vs {agents[1]} · turn cap {cfg.max_turns}"
        ),
        "Outcomes: " + " · ".join(f"{o.value} {summary.outcomes[o]}" for o in Outcome if summary.outcomes.get(o)),
        "",
        "Win rate vs other entrants (decisive games, 95% Wilson interval)",
    ]
    for entrant, p in sorted(summary.entrant_rates.items(), key=lambda kv: -kv[1].rate):
        lines.append(f"  {entrant:<10} {_pct(p)}")

    names = sorted({m.first for m in summary.matchups} | {m.second for m in summary.matchups})
    if len(names) > 1:
        width = max(8, *(len(n) + 1 for n in names))
        lines += [
            "",
            "Matchups (row's win rate vs column)",
            " " * (width + 2) + "".join(f"{n:>{width}}" for n in names),
        ]
        for row in names:
            cells = []
            for col in names:
                m = summary.matchup(row, col)
                if row == col or m is None or m.first_rate.trials == 0:
                    cells.append(f"{'-':>{width}}")
                else:
                    cells.append(f"{m.rate_for(row).rate:>{width}.0%}")
            lines.append(f"  {row:<{width}}" + "".join(cells))

    length = summary.length
    lines += [
        "",
        f"Seat 0 (moves first) wins {_pct(summary.seat_zero_rate)}",
        (
            f"Match length (turns): mean {length.mean:.1f} · median {length.p50} · "
            f"p95 {length.p95} · longest {length.longest}"
        ),
        "",
        "Action usage",
    ]
    for entrant, counts in summary.usage.items():
        total = sum(counts.values())
        parts = (f"{label} {n / total:.0%}" for label, n in sorted(counts.items(), key=lambda kv: -kv[1]))
        lines.append(f"  {entrant:<10} " + " · ".join(parts))

    bugs = [f for f in findings if f.severity is Severity.BUG]
    warnings = [f for f in findings if f.severity is Severity.WARNING]
    lines += ["", f"Findings: {len(bugs)} bug(s), {len(warnings)} balance warning(s)"]
    for f in (*bugs, *warnings):
        lines.append(f"  [{f.severity.value.upper()}] {f.category}: {f.message}")
    if not findings:
        lines.append("  none: no bugs, and nothing is significantly out of balance")
    return "\n".join(lines)


def report_to_dict(
    run: SimulationRun, summary: Summary, findings: Sequence[Finding], agents: Sequence[str]
) -> dict[str, Any]:
    def prop(p: Proportion) -> dict[str, Any]:
        low, high = p.interval(Z_95)
        return {"wins": p.successes, "decisive": p.trials, "rate": p.rate, "ci95": [low, high]}

    cfg = run.config
    return {
        "config": {
            "master_seed": cfg.master_seed,
            "matches_per_pairing": cfg.matches_per_pairing,
            "max_turns": cfg.max_turns,
            "include_mirrors": cfg.include_mirrors,
            "agents": list(agents),
        },
        "elapsed_seconds": run.elapsed_seconds,
        "total_matches": summary.total,
        "outcomes": {o.value: n for o, n in summary.outcomes.items()},
        "entrants": {e: prop(p) for e, p in summary.entrant_rates.items()},
        "seat_zero": prop(summary.seat_zero_rate),
        "matchups": [
            {
                "entrants": [m.first, m.second],
                "games": m.games,
                "wins": [m.first_wins, m.second_wins],
                "draws": m.draws,
                "stalemates": m.stalemates,
            }
            for m in summary.matchups
        ],
        "length": asdict(summary.length),
        "usage": summary.usage,
        "findings": [
            {"severity": f.severity.value, "category": f.category, "subject": f.subject, "message": f.message}
            for f in findings
        ],
        "failures": [
            {"seed": r.seed, "lineup": list(r.lineup), "outcome": r.outcome.value, "detail": r.detail}
            for r in summary.failures
        ],
    }
