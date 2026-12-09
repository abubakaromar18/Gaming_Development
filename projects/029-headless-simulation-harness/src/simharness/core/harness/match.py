"""Running one match headlessly, with every bug turned into data.

``run_match`` is the unit of work the whole harness is built on. It never
raises for a problem in the game or an agent: crashes, broken invariants,
infinite games, dead ends and illegal moves all become a ``MatchResult`` that
carries the seed needed to reproduce them. One bad match must not take down a
10,000-match batch.
"""

from __future__ import annotations

import re
import traceback
from collections import Counter
from dataclasses import dataclass
from enum import Enum
from os.path import basename

from ..rng import derive_seed, make_rng
from .game import Agent, Game

# Sub-stream ids under a match seed. Each consumer gets its own RNG.
GAME_STREAM = 0
AGENT_STREAMS = (1, 2)


class Outcome(str, Enum):
    WIN = "win"
    DRAW = "draw"
    STALEMATE = "stalemate"  # hit the turn cap: a degenerate or looping game
    CRASH = "crash"  # the game or an agent raised
    INVARIANT = "invariant"  # the state broke one of the game's own rules
    STUCK = "stuck"  # not over, but no legal actions
    ILLEGAL = "illegal-action"  # an agent returned an action that wasn't offered

    @property
    def is_bug(self) -> bool:
        return self in _BUG_OUTCOMES


_BUG_OUTCOMES = frozenset({Outcome.CRASH, Outcome.INVARIANT, Outcome.STUCK, Outcome.ILLEGAL})


@dataclass(frozen=True)
class MatchJob:
    """Everything needed to play (or replay) one match. Picklable."""

    index: int
    seed: int
    lineup: tuple[str, str]
    game: Game
    agents: tuple[Agent, Agent]
    max_turns: int
    record_trace: bool = False


@dataclass(frozen=True)
class MatchResult:
    index: int
    seed: int
    lineup: tuple[str, str]
    agent_names: tuple[str, str]
    outcome: Outcome
    winner: int | None
    turns: int
    usage: tuple[tuple[tuple[str, str], int], ...]  # ((entrant, label), count), sorted
    detail: str = ""
    symptom: str = ""  # detail with per-match specifics removed, for grouping identical bugs
    trace: tuple[str, ...] = ()

    @property
    def winner_name(self) -> str | None:
        return None if self.winner is None else self.lineup[self.winner]


def run_match(job: MatchJob) -> MatchResult:
    """Play one match to completion (or failure) and describe what happened."""
    game, agents = job.game, job.agents
    game_rng = make_rng(derive_seed(job.seed, GAME_STREAM))
    agent_rngs = tuple(make_rng(derive_seed(job.seed, s)) for s in AGENT_STREAMS)
    usage: Counter[tuple[str, str]] = Counter()
    trace: list[str] = []
    turns = 0

    def finish(outcome: Outcome, winner: int | None = None, detail: str = "", symptom: str = "") -> MatchResult:
        return MatchResult(
            index=job.index,
            seed=job.seed,
            lineup=job.lineup,
            agent_names=(agents[0].name, agents[1].name),
            outcome=outcome,
            winner=winner,
            turns=turns,
            usage=tuple(sorted(usage.items())),
            detail=detail,
            symptom=symptom,
            trace=tuple(trace),
        )

    try:
        state = game.new_match(job.lineup, game_rng)
        if job.record_trace:
            trace.append(f"start  {game.describe(state)}")
        violations = game.check_invariants(state)
        if violations:
            return finish(
                Outcome.INVARIANT,
                detail=f"after setup: {'; '.join(violations)}",
                symptom=f"after setup: {_normalize(violations)}",
            )

        while not game.is_over(state):
            if turns >= job.max_turns:
                return finish(
                    Outcome.STALEMATE, detail=f"no result after {job.max_turns} turns", symptom="turn cap reached"
                )
            seat = game.current_seat(state)
            actions = list(game.legal_actions(state))
            if not actions:
                return finish(
                    Outcome.STUCK,
                    detail=f"seat {seat} has no legal actions on turn {turns}",
                    symptom="no legal actions in an unfinished game",
                )
            action = agents[seat].choose(game, state, actions, agent_rngs[seat])
            if action not in actions:
                return finish(
                    Outcome.ILLEGAL,
                    detail=f"agent {agents[seat].name!r} chose {action!r} on turn {turns}; legal: {actions!r}",
                    symptom=f"agent {agents[seat].name!r} chose an action that was not offered",
                )
            label = game.action_label(state, action)
            usage[(job.lineup[seat], label)] += 1
            game.apply(state, action, game_rng)
            turns += 1
            if job.record_trace:
                trace.append(f"t{turns:<4}  seat {seat} {label:<14} -> {game.describe(state)}")
            violations = game.check_invariants(state)
            if violations:
                return finish(
                    Outcome.INVARIANT,
                    detail=f"turn {turns} after {job.lineup[seat]} used {label}: {'; '.join(violations)}",
                    symptom=f"after {label}: {_normalize(violations)}",
                )
    except Exception as exc:  # noqa: BLE001 - recording arbitrary game crashes is the point
        detail, symptom = _describe_exception(exc, turns)
        return finish(Outcome.CRASH, detail=detail, symptom=symptom)

    winner = game.winner(state)
    return finish(Outcome.DRAW if winner is None else Outcome.WIN, winner=winner)


def _describe_exception(exc: Exception, turns: int) -> tuple[str, str]:
    """Detail ``KeyError: 'x' (rules.py:88 in apply, turn 12)`` and symptom ``KeyError at rules.py:88 in apply``.

    The symptom keeps the exception type and the raising line but drops the
    message, which often contains per-match values.
    """
    name = type(exc).__name__
    frames = traceback.extract_tb(exc.__traceback__)
    if not frames:
        return f"{name}: {exc} (turn {turns})", name
    last = frames[-1]
    location = f"{basename(last.filename)}:{last.lineno} in {last.name}"
    return f"{name}: {exc} ({location}, turn {turns})", f"{name} at {location}"


def _normalize(violations: list[str]) -> str:
    """Replace numbers so 'hp 112 > max 110' and 'hp 131 > max 110' group together."""
    return "; ".join(re.sub(r"-?\d+", "N", v) for v in violations)
