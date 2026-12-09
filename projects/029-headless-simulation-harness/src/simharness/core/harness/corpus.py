"""A regression corpus: failing matches saved so they can be replayed forever.

A fuzzer that finds a bug once is useful; one that remembers the bug and
checks it on every future run is what keeps it fixed. Each case stores just
enough to rebuild the ``MatchJob``: the seed, the lineup, the agents and the
turn cap. The game itself is not serialized, so a case replays against the
current rules, which is exactly what a regression check wants.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from .match import MatchResult, Outcome

CORPUS_VERSION = 1


class CorpusError(ValueError):
    pass


@dataclass(frozen=True)
class FailureCase:
    seed: int
    lineup: tuple[str, str]
    agents: tuple[str, str]
    max_turns: int
    outcome: Outcome
    detail: str

    @classmethod
    def from_result(cls, result: MatchResult, max_turns: int) -> FailureCase:
        return cls(result.seed, result.lineup, result.agent_names, max_turns, result.outcome, result.detail)

    @property
    def key(self) -> tuple[int, tuple[str, str], tuple[str, str]]:
        return (self.seed, self.lineup, self.agents)

    def to_dict(self) -> dict[str, Any]:
        return {
            "seed": self.seed,
            "lineup": list(self.lineup),
            "agents": list(self.agents),
            "max_turns": self.max_turns,
            "outcome": self.outcome.value,
            "detail": self.detail,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any]) -> FailureCase:
        try:
            lineup = tuple(data["lineup"])
            agents = tuple(data["agents"])
            seed, max_turns = data["seed"], data["max_turns"]
            if len(lineup) != 2 or len(agents) != 2:
                raise CorpusError("lineup and agents must have exactly two entries")
            if not isinstance(seed, int) or not isinstance(max_turns, int) or max_turns < 1:
                raise CorpusError("seed must be an integer and max_turns a positive integer")
            return cls(seed, lineup, agents, max_turns, Outcome(data["outcome"]), str(data.get("detail", "")))  # type: ignore[arg-type]
        except KeyError as exc:
            raise CorpusError(f"case is missing field {exc.args[0]!r}") from None
        except (TypeError, ValueError) as exc:
            if isinstance(exc, CorpusError):
                raise
            raise CorpusError(f"malformed case: {exc}") from None


def merge(existing: Iterable[FailureCase], new: Iterable[FailureCase]) -> list[FailureCase]:
    """Union of both, keeping the first copy of each (seed, lineup, agents)."""
    merged: dict[tuple, FailureCase] = {}
    for case in (*existing, *new):
        merged.setdefault(case.key, case)
    return list(merged.values())


def corpus_to_dict(cases: Iterable[FailureCase]) -> dict[str, Any]:
    return {"version": CORPUS_VERSION, "cases": [c.to_dict() for c in cases]}


def corpus_from_dict(data: Any) -> list[FailureCase]:
    if not isinstance(data, dict) or data.get("version") != CORPUS_VERSION:
        raise CorpusError(f"expected a corpus object with version {CORPUS_VERSION}")
    cases = data.get("cases")
    if not isinstance(cases, list):
        raise CorpusError("'cases' must be a list")
    return [FailureCase.from_dict(c) for c in cases]
