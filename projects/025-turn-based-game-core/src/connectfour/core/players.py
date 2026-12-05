"""Pluggable players.

Every participant, human or AI, implements the same tiny :class:`Player`
protocol: given a read-only view of the game, return a column or ``None``
("not decided yet"). The turn manager polls the current player once per
update, so a human whose click hasn't arrived and an AI that answers instantly
look identical to it. Swapping a seat from human to AI is a constructor
argument, not a code change.
"""

from __future__ import annotations

import random
from collections import deque
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol, runtime_checkable

from .board import Board, BoardConfig, Disc
from .errors import ConfigError
from .game import Game


@runtime_checkable
class Player(Protocol):
    """Anything that can take a turn."""

    name: str

    def choose_move(self, game: Game) -> int | None:
        """Return a 0-based column to play, or ``None`` to keep waiting.

        ``game`` is a private copy: a player may search on it freely but can
        never change the real game. Only the turn manager applies moves.
        """
        ...


class HumanPlayer:
    """A seat fed by UI input.

    The front end calls :meth:`submit` when the player clicks a column or types
    a number. The move waits in a queue until the turn manager next polls, so
    input arriving mid-frame (or during the opponent's turn) is never lost and
    the core never blocks waiting for a person.
    """

    def __init__(self, name: str = "Human") -> None:
        self.name = name
        self._pending: deque[int] = deque()

    def submit(self, column: int) -> None:
        self._pending.append(column)

    def clear(self) -> None:
        """Drop queued input, e.g. after an undo so stale clicks don't replay."""
        self._pending.clear()

    @property
    def has_pending(self) -> bool:
        return bool(self._pending)

    def choose_move(self, game: Game) -> int | None:
        return self._pending.popleft() if self._pending else None


class RandomPlayer:
    """Plays a uniformly random legal column. A baseline opponent and a test fixture."""

    def __init__(self, rng: random.Random, name: str = "Random") -> None:
        self.name = name
        self._rng = rng

    def choose_move(self, game: Game) -> int | None:
        moves = game.legal_moves()
        return self._rng.choice(moves) if moves else None


# ----------------------------------------------------------------- the AI

WIN_SCORE = 1_000_000
"""Score of a won position. Real wins dwarf any heuristic value."""

# Heuristic weights for a window of `connect` cells (see `evaluate`).
_OWN_ALMOST = 5  # all but one of my discs, one gap
_OWN_HALF = 2  # all but two of my discs, two gaps
_THEIR_ALMOST = 4  # opponent threat; slightly less than our own so we prefer attacking
_CENTRE = 3  # per disc in the centre column, which joins the most lines


@lru_cache(maxsize=16)
def _windows(config: BoardConfig) -> tuple[tuple[int, ...], ...]:
    """Every run of ``connect`` cells on the board, as flat indices.

    Computed once per board shape. A 7x6 board has 69 such windows.
    """
    cols, rows, n = config.columns, config.rows, config.connect
    out: list[tuple[int, ...]] = []
    for c in range(cols):
        for r in range(rows):
            for dc, dr in ((1, 0), (0, 1), (1, 1), (1, -1)):
                end_c, end_r = c + dc * (n - 1), r + dr * (n - 1)
                if 0 <= end_c < cols and 0 <= end_r < rows:
                    out.append(tuple((c + dc * i) * rows + (r + dr * i) for i in range(n)))
    return tuple(out)


def evaluate(board: Board, disc: Disc) -> int:
    """Static score of ``board`` from ``disc``'s point of view; positive is good.

    The classic window heuristic: slide a window of ``connect`` cells over
    every line. A window holding discs of both colours is dead and scores
    nothing. A window that only one side occupies is a potential line, worth
    more the closer it is to complete. Centre-column discs get a bonus.
    """
    config = board.config
    flat = board.flat()
    n = config.connect
    them = disc.other
    score = 0
    for window in _windows(config):
        mine = theirs = 0
        for i in window:
            cell = flat[i]
            if cell is disc:
                mine += 1
            elif cell is them:
                theirs += 1
        if theirs == 0:
            if mine == n - 1:
                score += _OWN_ALMOST
            elif mine == n - 2 and n > 2:
                score += _OWN_HALF
        elif mine == 0 and theirs == n - 1:
            score -= _THEIR_ALMOST
    if config.columns % 2 == 1:
        centre = config.columns // 2
        rows = config.rows
        for i in range(centre * rows, centre * rows + rows):
            if flat[i] is disc:
                score += _CENTRE
            elif flat[i] is them:
                score -= _CENTRE
    return score


@dataclass(frozen=True)
class SearchResult:
    """What the AI found: the best columns (ties included), their score, and search effort."""

    best_moves: tuple[int, ...]
    score: int
    nodes: int


class NegamaxPlayer:
    """Depth-limited negamax with alpha-beta pruning.

    Negamax is minimax written once: because Connect Four is zero-sum, my
    score is minus my opponent's, so a single recursive function serves both
    sides by negating the child's result. Alpha-beta skips branches that
    can't change the decision, and trying centre columns first makes those
    cut-offs happen early. Wins are scored ``WIN_SCORE - ply`` so the AI
    takes the fastest win and drags out a loss as long as it can.

    Several columns often tie. A seeded RNG picks among them so games vary
    but any game can be replayed exactly from its seed.
    """

    def __init__(self, depth: int, rng: random.Random, name: str | None = None) -> None:
        if not 1 <= depth <= 12:
            raise ConfigError(f"AI depth must be 1..12, got {depth}")
        self.depth = depth
        self.name = name or f"AI (depth {depth})"
        self._rng = rng
        self._nodes = 0

    def choose_move(self, game: Game) -> int | None:
        if game.is_over:
            return None
        result = self.search(game)
        return self._rng.choice(result.best_moves)

    def search(self, game: Game) -> SearchResult:
        """Score every legal root move and return the best ones."""
        work = game.copy()
        self._nodes = 0
        best_score = -WIN_SCORE - 1
        best: list[int] = []
        for column in self._ordered(work, work.legal_moves()):
            work.play(column)
            # The window's lower edge sits just below the best score so far:
            # anything worse fails low cheaply, while a tie still gets an
            # exact score and joins the list of best moves.
            score = -self._negamax(work, self.depth - 1, -(WIN_SCORE + 1), -(best_score - 1))
            work.undo()
            if score > best_score:
                best_score, best = score, [column]
            elif score == best_score:
                best.append(column)
        return SearchResult(tuple(sorted(best)), best_score, self._nodes)

    def _negamax(self, game: Game, depth: int, alpha: int, beta: int) -> int:
        self._nodes += 1
        outcome = game.outcome
        if outcome is not None:
            # The previous move ended the game, so the side to move either
            # lost or drew. Subtracting ply prefers quicker wins.
            return 0 if outcome.winner is None else -(WIN_SCORE - game.ply)
        if depth == 0:
            return evaluate(game.board, game.to_move)
        best = -WIN_SCORE - 1
        for column in self._ordered(game, game.legal_moves()):
            game.play(column)
            score = -self._negamax(game, depth - 1, -beta, -alpha)
            game.undo()
            if score > best:
                best = score
            if best > alpha:
                alpha = best
            if alpha >= beta:
                break  # the opponent already has a better option elsewhere
        return best

    @staticmethod
    def _ordered(game: Game, moves: tuple[int, ...]) -> list[int]:
        centre = (game.config.columns - 1) / 2
        return sorted(moves, key=lambda c: abs(c - centre))
