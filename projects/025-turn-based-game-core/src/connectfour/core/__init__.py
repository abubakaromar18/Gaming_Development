"""Pure game logic: board, rules, players, and the turn manager. No I/O."""

from .board import Board, BoardConfig, Cell, Disc
from .errors import ConfigError, GameError, GameOverError, IllegalMoveError
from .game import EndReason, Game, MoveRecord, Outcome
from .players import HumanPlayer, NegamaxPlayer, Player, RandomPlayer, SearchResult, evaluate
from .turns import (
    Event,
    GameEnded,
    MovePlayed,
    MoveRejected,
    MovesUndone,
    TimeoutPolicy,
    TurnConfig,
    TurnManager,
    TurnStarted,
    TurnTimedOut,
)

__all__ = [
    "Board",
    "BoardConfig",
    "Cell",
    "ConfigError",
    "Disc",
    "EndReason",
    "Event",
    "Game",
    "GameEnded",
    "GameError",
    "GameOverError",
    "HumanPlayer",
    "IllegalMoveError",
    "MovePlayed",
    "MoveRecord",
    "MoveRejected",
    "MovesUndone",
    "NegamaxPlayer",
    "Outcome",
    "Player",
    "RandomPlayer",
    "SearchResult",
    "TimeoutPolicy",
    "TurnConfig",
    "TurnManager",
    "TurnStarted",
    "TurnTimedOut",
    "evaluate",
]
