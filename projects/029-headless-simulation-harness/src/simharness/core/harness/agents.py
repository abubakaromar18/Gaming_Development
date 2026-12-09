"""Game-agnostic agents."""

from __future__ import annotations

from collections.abc import Sequence
from random import Random
from typing import Any

from .game import Action, Game


class RandomAgent:
    """Picks uniformly among legal actions.

    Random play is a poor balance oracle (nobody plays like this) but an
    excellent bug hunter: it reaches odd states that a sensible agent avoids.
    """

    name = "random"

    def choose(self, game: Game, state: Any, actions: Sequence[Action], rng: Random) -> Action:
        return rng.choice(list(actions))
