"""The Connect Four board: gravity drops and last-move win detection.

The board is stored column-major: ``columns[c]`` is a list of discs from the
bottom up. That matches how the game is played (you choose a column, the disc
falls onto the stack), makes a drop an ``append`` and an undo a ``pop``, and
means "is this column full?" is a length check.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from .errors import ConfigError, IllegalMoveError

Cell = tuple[int, int]
"""A board coordinate as ``(column, row)``; row 0 is the bottom."""

# The four line directions through a cell. Each is walked both ways
# (+d and -d), so these cover horizontal, vertical and both diagonals.
_DIRECTIONS: tuple[tuple[int, int], ...] = ((1, 0), (0, 1), (1, 1), (1, -1))


class Disc(Enum):
    """A player's colour. Also used as the player id throughout the core."""

    RED = "X"
    YELLOW = "O"

    @property
    def other(self) -> Disc:
        return Disc.YELLOW if self is Disc.RED else Disc.RED

    @property
    def symbol(self) -> str:
        return self.value


@dataclass(frozen=True)
class BoardConfig:
    """Board dimensions and the line length needed to win.

    The classic game is 7x6, connect 4. Other sizes are supported so the same
    core can run Connect Three on a small board (handy for tests and for
    showing exhaustive search) or a wide 9x7 variant.
    """

    columns: int = 7
    rows: int = 6
    connect: int = 4

    def __post_init__(self) -> None:
        if not 2 <= self.columns <= 16:
            raise ConfigError(f"columns must be 2..16, got {self.columns}")
        if not 2 <= self.rows <= 16:
            raise ConfigError(f"rows must be 2..16, got {self.rows}")
        if not 2 <= self.connect <= max(self.columns, self.rows):
            raise ConfigError(
                f"connect must be 2..{max(self.columns, self.rows)} for a "
                f"{self.columns}x{self.rows} board, got {self.connect}"
            )


class Board:
    """A mutable grid of discs with gravity.

    The board knows nothing about whose turn it is; that is the rules layer's
    job (:class:`~connectfour.core.game.Game`). It only enforces physical
    legality: the column exists and has room.
    """

    __slots__ = ("config", "_columns")

    def __init__(self, config: BoardConfig | None = None) -> None:
        self.config = config or BoardConfig()
        self._columns: list[list[Disc]] = [[] for _ in range(self.config.columns)]

    # ----------------------------------------------------------------- queries

    def cell(self, column: int, row: int) -> Disc | None:
        """The disc at ``(column, row)``, or ``None`` if empty or off-board."""
        if not (0 <= column < self.config.columns and 0 <= row < self.config.rows):
            return None
        stack = self._columns[column]
        return stack[row] if row < len(stack) else None

    def height(self, column: int) -> int:
        """How many discs are in ``column``; also the row the next one lands on."""
        self._check_column(column)
        return len(self._columns[column])

    def is_column_full(self, column: int) -> bool:
        return self.height(column) >= self.config.rows

    def legal_moves(self) -> tuple[int, ...]:
        """Columns that still have room, left to right."""
        rows = self.config.rows
        return tuple(c for c, stack in enumerate(self._columns) if len(stack) < rows)

    def is_full(self) -> bool:
        return all(len(stack) >= self.config.rows for stack in self._columns)

    def flat(self) -> list[Disc | None]:
        """Every cell in one list, indexed ``column * rows + row``.

        A cheap snapshot for hot loops such as the AI's evaluation function,
        which would otherwise pay a method call per cell.
        """
        rows = self.config.rows
        out: list[Disc | None] = []
        for stack in self._columns:
            out.extend(stack)
            out.extend([None] * (rows - len(stack)))
        return out

    @property
    def disc_count(self) -> int:
        return sum(len(stack) for stack in self._columns)

    # --------------------------------------------------------------- mutation

    def drop(self, column: int, disc: Disc) -> int:
        """Drop ``disc`` into ``column`` and return the row it landed on."""
        self._check_column(column)
        stack = self._columns[column]
        if len(stack) >= self.config.rows:
            raise IllegalMoveError(f"column {column + 1} is full")
        stack.append(disc)
        return len(stack) - 1

    def lift(self, column: int) -> Disc:
        """Remove and return the top disc of ``column`` (the inverse of :meth:`drop`)."""
        self._check_column(column)
        stack = self._columns[column]
        if not stack:
            raise IllegalMoveError(f"column {column + 1} is empty")
        return stack.pop()

    def copy(self) -> Board:
        clone = Board.__new__(Board)
        clone.config = self.config
        clone._columns = [list(stack) for stack in self._columns]
        return clone

    # ---------------------------------------------------------- win detection

    def winning_line(self, column: int, row: int) -> tuple[Cell, ...] | None:
        """Return the winning cells through ``(column, row)``, if any.

        Only lines through the most recent disc can be new wins, so instead of
        rescanning the whole board after every move we walk outwards from that
        one cell in each of the four directions and count matching neighbours.
        That is O(connect) per move rather than O(columns x rows x connect).

        When the disc completes more than one line (or a line longer than
        ``connect``), the first full run found is returned, ordered from one
        end to the other so a renderer can highlight it.
        """
        disc = self.cell(column, row)
        if disc is None:
            return None
        need = self.config.connect
        for dc, dr in _DIRECTIONS:
            backward = self._run(column, row, -dc, -dr, disc)
            forward = self._run(column, row, dc, dr, disc)
            if backward + 1 + forward >= need:
                start = (column - dc * backward, row - dr * backward)
                length = backward + 1 + forward
                return tuple((start[0] + dc * i, start[1] + dr * i) for i in range(length))
        return None

    def _run(self, column: int, row: int, dc: int, dr: int, disc: Disc) -> int:
        """Count consecutive ``disc`` cells from ``(column, row)`` in one direction, excluding the start."""
        count = 0
        c, r = column + dc, row + dr
        while self.cell(c, r) is disc:
            count += 1
            c += dc
            r += dr
        return count

    # ------------------------------------------------------------- helpers

    def _check_column(self, column: int) -> None:
        if not isinstance(column, int) or isinstance(column, bool):
            raise IllegalMoveError(f"column must be an int, got {column!r}")
        if not 0 <= column < self.config.columns:
            raise IllegalMoveError(
                f"column {column + 1} is off the board (1..{self.config.columns})"
            )

    def rows_top_down(self) -> list[list[Disc | None]]:
        """The grid as display rows, top row first."""
        return [
            [self.cell(c, r) for c in range(self.config.columns)]
            for r in reversed(range(self.config.rows))
        ]

    @classmethod
    def from_moves(cls, moves: str, config: BoardConfig | None = None) -> Board:
        """Build a board from a 1-based move string like ``"4453"``; RED moves first.

        This is the notation Connect Four solvers use, and it keeps test
        positions short and readable.
        """
        board = cls(config)
        disc = Disc.RED
        for ch in moves:
            board.drop(int(ch) - 1, disc)
            disc = disc.other
        return board
