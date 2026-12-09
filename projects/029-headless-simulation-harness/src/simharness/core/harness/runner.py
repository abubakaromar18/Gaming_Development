"""Planning and executing a batch of matches.

Planning is pure: the same game, roster, agents and config always produce the
same list of jobs with the same seeds. Execution is delegated to an injected
``Executor`` (serial for tests, a process pool for speed), and results are
sorted by match index afterwards, so the output never depends on how many
workers ran or in which order they finished.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from typing import Protocol, TypeVar

from ..rng import derive_seed
from .game import Agent, Game
from .match import MatchJob, MatchResult, run_match

T = TypeVar("T")
R = TypeVar("R")


class Executor(Protocol):
    def map(self, fn: Callable[[T], R], items: Iterable[T]) -> Iterable[R]: ...


@dataclass(frozen=True)
class SimConfig:
    master_seed: int = 1
    matches_per_pairing: int = 100
    max_turns: int = 200
    include_mirrors: bool = True

    def __post_init__(self) -> None:
        if self.matches_per_pairing < 1:
            raise ValueError("matches_per_pairing must be at least 1")
        if self.max_turns < 1:
            raise ValueError("max_turns must be at least 1")


@dataclass(frozen=True)
class SimulationRun:
    config: SimConfig
    results: tuple[MatchResult, ...]
    elapsed_seconds: float

    @property
    def matches_per_second(self) -> float:
        return len(self.results) / self.elapsed_seconds if self.elapsed_seconds > 0 else float("inf")


def plan_matches(
    game: Game,
    entrants: Sequence[str],
    agents: tuple[Agent, Agent],
    config: SimConfig,
) -> list[MatchJob]:
    """Every ordered pairing, ``matches_per_pairing`` times.

    Ordered pairs mean A-vs-B and B-vs-A are both played, so each entrant
    spends equal time in each seat and first-mover advantage cancels out of
    the matchup numbers (and can be measured on its own).
    """
    if not entrants:
        raise ValueError("at least one entrant is required")
    if len(set(entrants)) != len(entrants):
        raise ValueError(f"duplicate entrants in {list(entrants)!r}")
    known = set(game.entrants())
    unknown = [e for e in entrants if e not in known]
    if unknown:
        raise ValueError(f"unknown entrants {unknown!r}; {game.name} has {sorted(known)!r}")

    jobs: list[MatchJob] = []
    for first in entrants:
        for second in entrants:
            if first == second and not config.include_mirrors:
                continue
            for _ in range(config.matches_per_pairing):
                index = len(jobs)
                jobs.append(
                    MatchJob(
                        index=index,
                        seed=derive_seed(config.master_seed, index),
                        lineup=(first, second),
                        game=game,
                        agents=agents,
                        max_turns=config.max_turns,
                    )
                )
    return jobs


def run_simulation(
    jobs: Sequence[MatchJob],
    config: SimConfig,
    executor: Executor,
    clock: Callable[[], float],
) -> SimulationRun:
    """Run ``jobs`` on ``executor``. ``clock`` is only used to report throughput."""
    started = clock()
    results = sorted(executor.map(run_match, jobs), key=lambda r: r.index)
    return SimulationRun(config=config, results=tuple(results), elapsed_seconds=clock() - started)
