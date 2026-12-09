"""Turning statistics into findings a designer or programmer can act on.

A finding is raised only when the confidence interval lies entirely outside
the tolerance band, not when the point estimate does. With 50 games a 60% win
rate is noise; with 5,000 it is a real problem. The cost is that small runs
report fewer problems, which is the honest answer: they can't tell yet.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import Enum

from .stats import Z_95, Proportion, Summary


class Severity(str, Enum):
    BUG = "bug"
    WARNING = "warning"


@dataclass(frozen=True)
class Finding:
    severity: Severity
    category: str
    subject: str
    message: str


@dataclass(frozen=True)
class BalanceThresholds:
    z: float = Z_95
    entrant_tolerance: float = 0.05  # overall win rate should be 50% ± this
    matchup_tolerance: float = 0.20  # counters are fine; hard counters are not
    seat_tolerance: float = 0.05  # first-mover advantage
    max_stalemate_rate: float = 0.01
    min_action_share: float = 0.03  # below this, content is effectively dead
    failure_examples: int = 3

    def __post_init__(self) -> None:
        for name in (
            "entrant_tolerance",
            "matchup_tolerance",
            "seat_tolerance",
            "max_stalemate_rate",
            "min_action_share",
        ):
            value = getattr(self, name)
            if not 0 <= value < 1:
                raise ValueError(f"{name} must be in [0, 1), got {value}")


def _deviation(p: Proportion, tolerance: float, z: float) -> str | None:
    """'above'/'below' if the whole interval is outside 0.5 ± tolerance, else None."""
    if p.trials == 0:
        return None
    low, high = p.interval(z)
    if low > 0.5 + tolerance:
        return "above"
    if high < 0.5 - tolerance:
        return "below"
    return None


def _fmt(p: Proportion, z: float) -> str:
    low, high = p.interval(z)
    return f"{p.rate:.1%} [{low:.1%}, {high:.1%}] over {p.trials} decisive games"


def analyze(
    summary: Summary,
    labels_by_entrant: Mapping[str, Sequence[str]],
    thresholds: BalanceThresholds | None = None,
) -> list[Finding]:
    """Bugs first (grouped by symptom), then balance warnings."""
    t = thresholds or BalanceThresholds()
    findings: list[Finding] = []

    # Bugs: group identical symptoms so 400 copies of one crash read as one finding.
    groups: dict[tuple[str, str], list] = defaultdict(list)
    for r in summary.failures:
        groups[(r.outcome.value, r.symptom)].append(r)
    for (outcome, symptom), cases in sorted(groups.items(), key=lambda kv: -len(kv[1])):
        examples = _examples([(c.seed, c.lineup) for c in cases[: t.failure_examples]])
        findings.append(
            Finding(
                Severity.BUG,
                outcome,
                symptom,
                f"{len(cases)} match(es): {cases[0].detail}. Reproduce: {examples}",
            )
        )

    for entrant, p in summary.entrant_rates.items():
        side = _deviation(p, t.entrant_tolerance, t.z)
        if side:
            word = "overpowered" if side == "above" else "underpowered"
            findings.append(
                Finding(Severity.WARNING, "entrant-strength", entrant, f"{entrant} looks {word}: {_fmt(p, t.z)}")
            )

    for m in summary.matchups:
        if not m.is_mirror:
            side = _deviation(m.first_rate, t.matchup_tolerance, t.z)
            if side:
                winner, loser = (m.first, m.second) if side == "above" else (m.second, m.first)
                findings.append(
                    Finding(
                        Severity.WARNING,
                        "hard-counter",
                        f"{winner} vs {loser}",
                        f"{winner} hard-counters {loser}: {_fmt(m.rate_for(winner), t.z)}",
                    )
                )
        if m.stalemate_rate > t.max_stalemate_rate:
            examples = _examples(summary.stalemate_examples.get((m.first, m.second), ()))
            findings.append(
                Finding(
                    Severity.WARNING,
                    "stalemate",
                    f"{m.first} vs {m.second}",
                    f"{m.first} vs {m.second}: {m.stalemates}/{m.games} games ({m.stalemate_rate:.1%}) "
                    f"hit the turn cap. Reproduce: {examples}",
                )
            )

    side = _deviation(summary.seat_zero_rate, t.seat_tolerance, t.z)
    if side:
        who = "first" if side == "above" else "second"
        findings.append(
            Finding(
                Severity.WARNING,
                "seat-advantage",
                "seat 0",
                f"moving {who} is a significant advantage: seat 0 wins {_fmt(summary.seat_zero_rate, t.z)}",
            )
        )

    for entrant, labels in labels_by_entrant.items():
        counts = summary.usage.get(entrant, {})
        total = sum(counts.values())
        if total == 0:
            continue
        for label in labels:
            share = counts.get(label, 0) / total
            if share < t.min_action_share:
                findings.append(
                    Finding(
                        Severity.WARNING,
                        "dead-content",
                        f"{entrant}:{label}",
                        f"{entrant}'s {label} is only {share:.1%} of {total} actions",
                    )
                )
    return findings


def _examples(cases: Sequence[tuple[int, tuple[str, str]]]) -> str:
    return ", ".join(f"seed {seed} ({lineup[0]} vs {lineup[1]})" for seed, lineup in cases)
