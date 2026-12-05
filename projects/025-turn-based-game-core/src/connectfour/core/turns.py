"""The turn manager: who acts now, for how long, and what happens next.

Turn-based games still run inside a real-time loop: the screen redraws at
60 fps while a player thinks. The :class:`TurnManager` bridges the two. Each
frame the host calls ``update(dt)``; the manager polls the current player,
applies at most one move, runs the turn clock, and publishes events that
the presentation layer turns into animations and sounds.

The manager owns the *flow* of the game; :class:`~connectfour.core.game.Game`
owns the *rules*; players own *decisions*. None of the three knows how the
board is drawn.
"""

from __future__ import annotations

import random
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from enum import Enum
from typing import Union

from .board import Disc
from .errors import ConfigError, GameError, GameOverError, IllegalMoveError
from .game import EndReason, Game, MoveRecord, Outcome
from .players import HumanPlayer, Player


class TimeoutPolicy(Enum):
    """What happens when the turn clock runs out."""

    RANDOM_MOVE = "random"  # play a random legal move for them (casual / online games)
    FORFEIT = "forfeit"  # the player loses (tournament clock)


@dataclass(frozen=True)
class TurnConfig:
    """Turn-clock settings. ``time_limit=None`` means turns never expire."""

    time_limit: float | None = None
    timeout_policy: TimeoutPolicy = TimeoutPolicy.RANDOM_MOVE

    def __post_init__(self) -> None:
        if self.time_limit is not None and self.time_limit <= 0:
            raise ConfigError(f"time_limit must be positive, got {self.time_limit}")


# ----------------------------------------------------------------- events


@dataclass(frozen=True)
class TurnStarted:
    disc: Disc
    ply: int
    player: str


@dataclass(frozen=True)
class MovePlayed:
    record: MoveRecord
    player: str
    forced: bool = False  # True when the turn clock chose the move


@dataclass(frozen=True)
class MoveRejected:
    disc: Disc
    column: object
    reason: str


@dataclass(frozen=True)
class TurnTimedOut:
    disc: Disc
    policy: TimeoutPolicy


@dataclass(frozen=True)
class MovesUndone:
    records: tuple[MoveRecord, ...]


@dataclass(frozen=True)
class GameEnded:
    outcome: Outcome


Event = Union[TurnStarted, MovePlayed, MoveRejected, TurnTimedOut, MovesUndone, GameEnded]
Listener = Callable[[Event], None]


class TurnManager:
    """Drives a :class:`Game` with one :class:`Player` per seat.

    The manager is a small state machine: *not started* → *awaiting a move*
    (repeating once per turn) → *over*. ``update(dt)`` is the only thing that
    advances it, which keeps it deterministic: the same players, seed and
    sequence of ``dt`` values always produce the same game.
    """

    def __init__(
        self,
        game: Game,
        players: Mapping[Disc, Player],
        rng: random.Random,
        config: TurnConfig | None = None,
    ) -> None:
        missing = [d.name for d in Disc if d not in players]
        if missing:
            raise ConfigError(f"no player for {', '.join(missing)}")
        for disc, player in players.items():
            if not isinstance(player, Player):
                raise ConfigError(f"{disc.name} seat is not a Player: {player!r}")
        self.game = game
        self.players: dict[Disc, Player] = dict(players)
        self.config = config or TurnConfig()
        self._rng = rng
        self._listeners: list[Listener] = []
        self._outbox: list[Event] = []
        self._turn_elapsed = 0.0
        self._started = False

    # ---------------------------------------------------------- observers

    def subscribe(self, listener: Listener) -> Callable[[], None]:
        """Call ``listener`` for every event; returns a function that unsubscribes it."""
        self._listeners.append(listener)

        def unsubscribe() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return unsubscribe

    # ------------------------------------------------------------ queries

    @property
    def current_disc(self) -> Disc:
        return self.game.to_move

    @property
    def current_player(self) -> Player:
        return self.players[self.game.to_move]

    @property
    def is_over(self) -> bool:
        return self.game.is_over

    @property
    def turn_elapsed(self) -> float:
        return self._turn_elapsed

    @property
    def time_remaining(self) -> float | None:
        """Seconds left on the current turn's clock, or ``None`` with no limit."""
        if self.config.time_limit is None:
            return None
        return max(0.0, self.config.time_limit - self._turn_elapsed)

    # ---------------------------------------------------------- the loop

    def start(self) -> list[Event]:
        """Announce the first turn. ``update`` calls this automatically if needed."""
        if self._started:
            raise GameError("turn manager already started")
        self._start()
        return self._flush()

    def update(self, dt: float) -> list[Event]:
        """Advance by ``dt`` seconds: poll the current player and run the clock.

        At most one move is applied per call, even if both seats answer
        instantly. That gives the presentation layer one frame per move to
        start a drop animation, and stops an AI-vs-AI game from finishing
        inside a single frame.

        Returns the events produced during this call (they are also sent to
        subscribers).
        """
        if dt < 0:
            raise ValueError(f"dt must be non-negative, got {dt}")
        if not self._started:
            self._start()
        if self.game.is_over:
            return self._flush()

        self._turn_elapsed += dt
        disc = self.game.to_move
        player = self.players[disc]
        column = player.choose_move(self.game.copy())
        if column is not None and self._try_play(column, player.name):
            return self._flush()

        limit = self.config.time_limit
        if limit is not None and self._turn_elapsed >= limit:
            self._handle_timeout(disc, player.name)
        return self._flush()

    # ---------------------------------------------------- player actions

    def resign(self, disc: Disc) -> list[Event]:
        """``disc`` concedes. Allowed on either player's turn, as in a real game."""
        outcome = self.game.forfeit(disc, EndReason.RESIGN)
        self._emit(GameEnded(outcome))
        return self._flush()

    def takeback(self, seat: Disc) -> list[Event]:
        """Undo moves until it is ``seat``'s turn again, undoing at least one.

        Against an AI that already replied, that is two plies (the reply and
        your move); in hot-seat play it is one. Queued human input is cleared
        so a stale click doesn't immediately replay the move.
        """
        if self.game.outcome is not None and self.game.outcome.reason in (
            EndReason.RESIGN,
            EndReason.TIMEOUT,
        ):
            raise GameOverError("cannot take back moves after a forfeit")
        plies = 1 if self.game.to_move is not seat else 2
        if plies > self.game.ply:
            raise IllegalMoveError(f"{seat.name} has no move to take back")
        undone = tuple(self.game.undo() for _ in range(plies))
        for player in self.players.values():
            if isinstance(player, HumanPlayer):
                player.clear()
        self._emit(MovesUndone(undone))
        self._begin_turn()
        return self._flush()

    # ----------------------------------------------------------- internals

    def _start(self) -> None:
        self._started = True
        if self.game.is_over:
            self._emit(GameEnded(self.game.outcome))
        else:
            self._begin_turn()

    def _try_play(self, column: int, player_name: str, forced: bool = False) -> bool:
        disc = self.game.to_move
        try:
            record = self.game.play(column)
        except IllegalMoveError as err:
            # Invalid input is a normal event in a game (a click on a full
            # column), not a crash: report it and keep waiting.
            self._emit(MoveRejected(disc, column, str(err)))
            return False
        self._emit(MovePlayed(record, player_name, forced))
        if self.game.is_over:
            self._emit(GameEnded(self.game.outcome))
        else:
            self._begin_turn()
        return True

    def _handle_timeout(self, disc: Disc, player_name: str) -> None:
        policy = self.config.timeout_policy
        self._emit(TurnTimedOut(disc, policy))
        if policy is TimeoutPolicy.FORFEIT:
            self._emit(GameEnded(self.game.forfeit(disc, EndReason.TIMEOUT)))
        else:
            self._try_play(self._rng.choice(self.game.legal_moves()), player_name, forced=True)

    def _begin_turn(self) -> None:
        self._turn_elapsed = 0.0
        disc = self.game.to_move
        self._emit(TurnStarted(disc, self.game.ply, self.players[disc].name))

    def _emit(self, event: Event) -> None:
        self._outbox.append(event)
        for listener in list(self._listeners):
            listener(event)

    def _flush(self) -> list[Event]:
        events, self._outbox = self._outbox, []
        return events
