"""Tiny games with deliberately planted bugs, to prove the harness catches each kind.

They live in an importable module (not inside a test file) so they can be
pickled into worker processes like any real game.
"""

from __future__ import annotations

from dataclasses import dataclass
from random import Random


@dataclass
class CountdownState:
    lineup: tuple[str, str]
    counter: int
    active: int = 0
    winner: int | None = None
    over: bool = False


class CountdownGame:
    """Players take 1 or 2 off a counter; whoever reaches 0 wins.

    ``bug`` plants one defect:
      - ``crash``: ``apply`` divides by zero on about 1 in 20 moves
      - ``invariant``: "take 2" can drive the counter negative
      - ``stuck``: no legal actions when the counter is exactly 3
      - ``loop``: actions add to the counter, so the game never ends
      - ``draw``: the game ends in a draw at 0 instead of a win
    """

    name = "countdown"

    def __init__(self, start: int = 9, bug: str | None = None) -> None:
        self.start = start
        self.bug = bug

    def entrants(self) -> list[str]:
        return ["Alpha", "Beta"]

    def action_labels(self, entrant: str) -> list[str]:
        return ["take1", "take2"]

    def new_match(self, lineup: tuple[str, str], rng: Random) -> CountdownState:
        return CountdownState(lineup=lineup, counter=self.start)

    def current_seat(self, state: CountdownState) -> int:
        return state.active

    def legal_actions(self, state: CountdownState) -> list[str]:
        if self.bug == "stuck" and state.counter == 3:
            return []
        if self.bug == "invariant":
            return ["take1", "take2"]
        return ["take1", "take2"] if state.counter >= 2 else ["take1"]

    def apply(self, state: CountdownState, action: str, rng: Random) -> None:
        amount = 1 if action == "take1" else 2
        if self.bug == "crash" and rng.random() < 0.05:
            amount //= state.counter - state.counter
        state.counter += amount if self.bug == "loop" else -amount
        if state.counter <= 0:
            state.over = True
            state.winner = None if self.bug == "draw" else state.active
            return
        state.active = 1 - state.active

    def is_over(self, state: CountdownState) -> bool:
        return state.over

    def winner(self, state: CountdownState) -> int | None:
        return state.winner

    def check_invariants(self, state: CountdownState) -> list[str]:
        return [f"counter {state.counter} is negative"] if state.counter < 0 else []

    def action_label(self, state: CountdownState, action: str) -> str:
        return action

    def describe(self, state: CountdownState) -> str:
        return f"counter={state.counter} active={state.active}"


@dataclass
class CoinState:
    lineup: tuple[str, str]
    flips: int = 0
    active: int = 0
    winner: int | None = None


class CoinGame:
    """Both seats flip once; then a fair coin decides. Perfectly balanced by construction."""

    name = "coin"

    def __init__(self, entrants: tuple[str, ...] = ("Red", "Blue", "Green")) -> None:
        self._entrants = list(entrants)

    def entrants(self) -> list[str]:
        return self._entrants

    def action_labels(self, entrant: str) -> list[str]:
        return ["flip"]

    def new_match(self, lineup: tuple[str, str], rng: Random) -> CoinState:
        return CoinState(lineup=lineup)

    def current_seat(self, state: CoinState) -> int:
        return state.active

    def legal_actions(self, state: CoinState) -> list[str]:
        return ["flip"]

    def apply(self, state: CoinState, action: str, rng: Random) -> None:
        state.flips += 1
        state.active = 1 - state.active
        if state.flips == 2:
            state.winner = rng.randrange(2)

    def is_over(self, state: CoinState) -> bool:
        return state.winner is not None

    def winner(self, state: CoinState) -> int | None:
        return state.winner

    def check_invariants(self, state: CoinState) -> list[str]:
        return []

    def action_label(self, state: CoinState, action: str) -> str:
        return action

    def describe(self, state: CoinState) -> str:
        return f"flips={state.flips}"


class CheatingAgent:
    """Returns an action that was never offered."""

    name = "cheater"

    def choose(self, game, state, actions, rng):
        return "teleport"


class FirstActionAgent:
    name = "first"

    def choose(self, game, state, actions, rng):
        return actions[0]
