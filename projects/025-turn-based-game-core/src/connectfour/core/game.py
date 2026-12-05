"""Game rules: whose turn it is, move history, outcome, and undo.

:class:`Game` is the authoritative rules object. It wraps a :class:`Board`
and adds everything the board doesn't know: turn order, the move list, and
whether (and how) the game has ended. It is deterministic and has no notion of
time or players; the :class:`~connectfour.core.turns.TurnManager` drives it.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from .board import Board, BoardConfig, Cell, Disc
from .errors import GameError, GameOverError, IllegalMoveError


class EndReason(Enum):
    CONNECT = "connect"  # a line of `connect` discs
    DRAW = "draw"  # board full, no line
    RESIGN = "resign"  # a player conceded
    TIMEOUT = "timeout"  # a player ran out of time under the forfeit policy


@dataclass(frozen=True)
class Outcome:
    """How a finished game ended. ``winner`` is ``None`` only for a draw."""

    reason: EndReason
    winner: Disc | None = None
    line: tuple[Cell, ...] = ()

    @property
    def is_draw(self) -> bool:
        return self.reason is EndReason.DRAW


@dataclass(frozen=True)
class MoveRecord:
    """One played move. ``ply`` counts half-moves from 0."""

    ply: int
    disc: Disc
    column: int
    row: int


class Game:
    """Connect Four rules on top of a :class:`Board`.

    Typical use::

        game = Game()
        game.play(3)          # RED drops in the centre column
        game.play(3)          # YELLOW stacks on top
        game.undo()           # take YELLOW's move back
    """

    def __init__(self, config: BoardConfig | None = None, first: Disc = Disc.RED) -> None:
        self.board = Board(config)
        self.first = first
        self._to_move = first
        self._history: list[MoveRecord] = []
        self._outcome: Outcome | None = None

    # ----------------------------------------------------------------- queries

    @property
    def config(self) -> BoardConfig:
        return self.board.config

    @property
    def to_move(self) -> Disc:
        return self._to_move

    @property
    def history(self) -> tuple[MoveRecord, ...]:
        return tuple(self._history)

    @property
    def ply(self) -> int:
        return len(self._history)

    @property
    def outcome(self) -> Outcome | None:
        return self._outcome

    @property
    def is_over(self) -> bool:
        return self._outcome is not None

    def legal_moves(self) -> tuple[int, ...]:
        return () if self.is_over else self.board.legal_moves()

    def is_legal(self, column: int) -> bool:
        return column in self.legal_moves()

    def move_string(self) -> str:
        """The game so far in 1-based solver notation, e.g. ``"4453"``.

        Only meaningful for boards of 9 columns or fewer (one digit per move).
        """
        return "".join(str(m.column + 1) for m in self._history)

    # --------------------------------------------------------------- mutation

    def play(self, column: int) -> MoveRecord:
        """Drop the side-to-move's disc in ``column`` and pass the turn."""
        if self.is_over:
            raise GameOverError("the game is over")
        row = self.board.drop(column, self._to_move)
        record = MoveRecord(ply=len(self._history), disc=self._to_move, column=column, row=row)
        self._history.append(record)

        line = self.board.winning_line(column, row)
        if line is not None:
            self._outcome = Outcome(EndReason.CONNECT, record.disc, line)
        elif self.board.is_full():
            self._outcome = Outcome(EndReason.DRAW)
        self._to_move = self._to_move.other
        return record

    def undo(self) -> MoveRecord:
        """Take back the last move. Also reopens a game that move had ended."""
        if not self._history:
            raise IllegalMoveError("no moves to undo")
        if self._outcome is not None and self._outcome.reason in (EndReason.RESIGN, EndReason.TIMEOUT):
            # A forfeit isn't a board event, so undoing a move can't reverse it.
            raise GameOverError(f"the game ended by {self._outcome.reason.value}; start a new one")
        record = self._history.pop()
        self.board.lift(record.column)
        self._to_move = record.disc
        self._outcome = None
        return record

    def forfeit(self, loser: Disc, reason: EndReason) -> Outcome:
        """End the game with ``loser`` conceding (resignation or flag fall)."""
        if reason not in (EndReason.RESIGN, EndReason.TIMEOUT):
            raise GameError(f"{reason.value} is not a forfeit reason")
        if self.is_over:
            raise GameOverError("the game is over")
        self._outcome = Outcome(reason, loser.other)
        return self._outcome

    def copy(self) -> Game:
        """An independent copy; players search on copies so they can't corrupt the real game."""
        clone = Game.__new__(Game)
        clone.board = self.board.copy()
        clone.first = self.first
        clone._to_move = self._to_move
        clone._history = list(self._history)
        clone._outcome = self._outcome
        return clone

    @classmethod
    def from_moves(cls, moves: str, config: BoardConfig | None = None) -> Game:
        """Replay a 1-based move string such as ``"4453"`` from the start."""
        game = cls(config)
        for ch in moves:
            game.play(int(ch) - 1)
        return game
