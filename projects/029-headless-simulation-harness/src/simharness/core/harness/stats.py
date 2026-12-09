"""Aggregating match results into balance statistics.

Win rates are reported with Wilson score intervals rather than a bare
percentage. "Mage wins 54%" means nothing without a sample size; "54%
[51.2, 56.8] over 1,200 games" tells a designer whether the number is noise.
Draws and stalemates are excluded from win-rate denominators (they are
reported separately), so a rate is "share of decisive games won".
"""

from __future__ import annotations

import math
from collections import Counter, defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from .match import MatchResult, Outcome

Z_95 = 1.959963984540054
STALEMATE_EXAMPLES = 3


def wilson_interval(successes: int, trials: int, z: float = Z_95) -> tuple[float, float]:
    """Wilson score interval for a binomial proportion.

    Unlike the textbook ``p ± z·sqrt(p(1-p)/n)``, it stays inside [0, 1] and
    behaves sensibly for small ``n`` and for rates near 0% or 100%.
    """
    if trials < 0 or not 0 <= successes <= trials:
        raise ValueError(f"invalid proportion {successes}/{trials}")
    if trials == 0:
        return (0.0, 1.0)
    p = successes / trials
    z2 = z * z
    denom = 1 + z2 / trials
    centre = (p + z2 / (2 * trials)) / denom
    half = z * math.sqrt(p * (1 - p) / trials + z2 / (4 * trials * trials)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


@dataclass(frozen=True)
class Proportion:
    successes: int
    trials: int

    @property
    def rate(self) -> float:
        return self.successes / self.trials if self.trials else 0.0

    def interval(self, z: float = Z_95) -> tuple[float, float]:
        return wilson_interval(self.successes, self.trials, z)


@dataclass(frozen=True)
class MatchupStats:
    """Results of ``first`` vs ``second`` in both seat orders (names sorted)."""

    first: str
    second: str
    games: int
    first_wins: int
    second_wins: int
    draws: int
    stalemates: int

    @property
    def is_mirror(self) -> bool:
        return self.first == self.second

    @property
    def first_rate(self) -> Proportion:
        return Proportion(self.first_wins, self.first_wins + self.second_wins)

    @property
    def stalemate_rate(self) -> float:
        return self.stalemates / self.games if self.games else 0.0

    def rate_for(self, entrant: str) -> Proportion:
        if entrant == self.first:
            return self.first_rate
        if entrant == self.second:
            return Proportion(self.second_wins, self.first_wins + self.second_wins)
        raise KeyError(entrant)


@dataclass(frozen=True)
class LengthStats:
    count: int
    mean: float
    p50: int
    p95: int
    longest: int


@dataclass(frozen=True)
class Summary:
    total: int
    outcomes: dict[Outcome, int]
    entrant_rates: dict[str, Proportion]  # non-mirror decisive games
    seat_zero_rate: Proportion  # seat 0's share of decisive games
    matchups: tuple[MatchupStats, ...]
    length: LengthStats  # finished (win/draw) games only
    usage: dict[str, dict[str, int]]  # entrant -> action label -> count
    failures: tuple[MatchResult, ...]
    # Up to STALEMATE_EXAMPLES (seed, lineup) per sorted pair, so a stalemate can be replayed.
    stalemate_examples: dict[tuple[str, str], tuple[tuple[int, tuple[str, str]], ...]]

    def matchup(self, a: str, b: str) -> MatchupStats | None:
        first, second = sorted((a, b))
        return next((m for m in self.matchups if (m.first, m.second) == (first, second)), None)


def percentile(sorted_values: Sequence[int], q: float) -> int:
    """Nearest-rank percentile of an already-sorted sequence."""
    if not sorted_values:
        return 0
    rank = max(1, math.ceil(q * len(sorted_values)))
    return sorted_values[min(rank, len(sorted_values)) - 1]


def summarize(results: Iterable[MatchResult]) -> Summary:
    results = tuple(results)
    outcomes = Counter(r.outcome for r in results)
    wins: Counter[str] = Counter()
    decisive: Counter[str] = Counter()
    seat_zero_wins = seat_decisive = 0
    pair: dict[tuple[str, str], Counter[str]] = defaultdict(Counter)
    usage: dict[str, Counter[str]] = defaultdict(Counter)
    lengths: list[int] = []
    stalemate_examples: dict[tuple[str, str], list[tuple[int, tuple[str, str]]]] = defaultdict(list)

    for r in results:
        a, b = r.lineup
        key = tuple(sorted((a, b)))
        bucket = pair[key]  # type: ignore[index]
        bucket["games"] += 1
        for (entrant, label), count in r.usage:
            usage[entrant][label] += count
        if r.outcome is Outcome.STALEMATE:
            bucket["stalemates"] += 1
            if len(stalemate_examples[key]) < STALEMATE_EXAMPLES:  # type: ignore[index]
                stalemate_examples[key].append((r.seed, r.lineup))  # type: ignore[index]
        elif r.outcome is Outcome.DRAW:
            bucket["draws"] += 1
        if r.outcome in (Outcome.WIN, Outcome.DRAW):
            lengths.append(r.turns)
        if r.outcome is not Outcome.WIN or r.winner is None:
            continue

        seat_decisive += 1
        seat_zero_wins += r.winner == 0
        winner, loser = r.lineup[r.winner], r.lineup[1 - r.winner]
        if a == b:
            continue  # a mirror has no "side" to credit; it only feeds the seat statistic
        bucket["first_wins" if winner == key[0] else "second_wins"] += 1
        wins[winner] += 1
        decisive[winner] += 1
        decisive[loser] += 1

    matchups = tuple(
        MatchupStats(
            first=k[0],
            second=k[1],
            games=c["games"],
            first_wins=c["first_wins"],
            second_wins=c["second_wins"],
            draws=c["draws"],
            stalemates=c["stalemates"],
        )
        for k, c in sorted(pair.items())
    )
    lengths.sort()
    return Summary(
        total=len(results),
        outcomes=dict(outcomes),
        entrant_rates={e: Proportion(wins[e], decisive[e]) for e in sorted(decisive)},
        seat_zero_rate=Proportion(seat_zero_wins, seat_decisive),
        matchups=matchups,
        length=LengthStats(
            count=len(lengths),
            mean=sum(lengths) / len(lengths) if lengths else 0.0,
            p50=percentile(lengths, 0.5),
            p95=percentile(lengths, 0.95),
            longest=lengths[-1] if lengths else 0,
        ),
        usage={e: dict(c) for e, c in sorted(usage.items())},
        failures=tuple(r for r in results if r.outcome.is_bug),
        stalemate_examples={k: tuple(v) for k, v in sorted(stalemate_examples.items())},
    )
