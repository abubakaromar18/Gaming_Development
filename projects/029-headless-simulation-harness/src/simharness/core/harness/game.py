"""The contracts between the harness and the game it tests.

The harness never imports a specific game. Anything that implements ``Game``
(two seats, discrete actions, a winner) can be simulated, checked and
balanced. Agents are the "players" that drive a game without a human.
"""

from __future__ import annotations

from collections.abc import Hashable, Sequence
from random import Random
from typing import Any, Protocol, runtime_checkable

Action = Hashable


@runtime_checkable
class Game(Protocol):
    """A two-seat, turn-based game the harness can drive headlessly.

    ``state`` is opaque to the harness: it is created by ``new_match`` and
    only ever passed back to the game. ``apply`` mutates it in place.
    """

    name: str

    def entrants(self) -> Sequence[str]:
        """Names that can fill a seat (heroes, decks, factions...)."""
        ...

    def action_labels(self, entrant: str) -> Sequence[str]:
        """Every action label ``entrant`` could ever use, for usage analysis."""
        ...

    def new_match(self, lineup: tuple[str, str], rng: Random) -> Any:
        """Create the initial state for ``lineup[0]`` (seat 0) vs ``lineup[1]``."""
        ...

    def current_seat(self, state: Any) -> int: ...

    def legal_actions(self, state: Any) -> Sequence[Action]: ...

    def apply(self, state: Any, action: Action, rng: Random) -> None: ...

    def is_over(self, state: Any) -> bool: ...

    def winner(self, state: Any) -> int | None:
        """The winning seat, or ``None`` for a draw / unfinished game."""
        ...

    def check_invariants(self, state: Any) -> list[str]:
        """Human-readable descriptions of every rule the state breaks."""
        ...

    def action_label(self, state: Any, action: Action) -> str:
        """A stable label for ``action``, used for usage statistics."""
        ...

    def describe(self, state: Any) -> str:
        """A one-line snapshot of the state, used in reproduction traces."""
        ...


@runtime_checkable
class Agent(Protocol):
    """Chooses one of the legal actions. Must be picklable for process pools."""

    name: str

    def choose(self, game: Game, state: Any, actions: Sequence[Action], rng: Random) -> Action: ...
