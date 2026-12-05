"""Exception hierarchy for the game core.

Everything derives from :class:`GameError` so a front end can catch the whole
family in one place, or a narrow subclass when it can recover.
"""


class GameError(Exception):
    """Base class for all game-core errors."""


class ConfigError(GameError, ValueError):
    """Invalid board or turn-manager configuration."""


class IllegalMoveError(GameError, ValueError):
    """A move the rules don't allow: off the board, a full column, or out of turn."""


class GameOverError(GameError):
    """An action that needs a game in progress was attempted after it ended."""
