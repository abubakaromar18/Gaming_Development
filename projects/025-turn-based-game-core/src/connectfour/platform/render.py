"""Text rendering of the board and of turn-manager events.

Pure functions from core state to strings, so the CLI stays a thin loop and
the output can be asserted on in tests.
"""

from __future__ import annotations

from ..core import (
    Board,
    Disc,
    EndReason,
    Event,
    GameEnded,
    MovePlayed,
    MoveRejected,
    MovesUndone,
    Outcome,
    TimeoutPolicy,
    TurnStarted,
    TurnTimedOut,
)

EMPTY = "."


def render_board(board: Board, highlight: tuple[tuple[int, int], ...] = ()) -> str:
    """Draw the board with column numbers; highlighted cells are bracketed.

    ::

          1  2  3  4  5  6  7
        | .  .  .  .  .  .  . |
        | .  .  . [X] .  .  . |
        +---------------------+
    """
    cols = board.config.columns
    marked = set(highlight)
    lines = [("  " + "".join(f"{c + 1:^3}" for c in range(cols))).rstrip()]
    for row_index, row in enumerate(board.rows_top_down()):
        r = board.config.rows - 1 - row_index
        cells = []
        for c, disc in enumerate(row):
            symbol = disc.symbol if disc else EMPTY
            cells.append(f"[{symbol}]" if (c, r) in marked else f" {symbol} ")
        lines.append(" |" + "".join(cells) + "|")
    lines.append(" +" + "-" * (cols * 3) + "+")
    return "\n".join(lines)


def describe_outcome(outcome: Outcome, names: dict[Disc, str]) -> str:
    if outcome.reason is EndReason.DRAW:
        return "Draw: the board is full."
    winner = outcome.winner
    loser = winner.other
    label = f"{names[winner]} ({winner.symbol})"
    if outcome.reason is EndReason.CONNECT:
        return f"{label} wins with {len(outcome.line)} in a row!"
    if outcome.reason is EndReason.RESIGN:
        return f"{names[loser]} resigned. {label} wins."
    return f"{names[loser]} ran out of time. {label} wins."


def describe_event(event: Event, names: dict[Disc, str]) -> str | None:
    """A one-line message for an event, or ``None`` if it needs no text."""
    if isinstance(event, TurnStarted):
        return None
    if isinstance(event, MovePlayed):
        rec = event.record
        note = " (auto-played on timeout)" if event.forced else ""
        return f"{event.player} ({rec.disc.symbol}) plays column {rec.column + 1}{note}."
    if isinstance(event, MoveRejected):
        return f"Move rejected: {event.reason}."
    if isinstance(event, TurnTimedOut):
        what = "a random move is played" if event.policy is TimeoutPolicy.RANDOM_MOVE else "forfeit"
        return f"{names[event.disc]} ran out of time: {what}."
    if isinstance(event, MovesUndone):
        cols = ", ".join(str(r.column + 1) for r in event.records)
        n = len(event.records)
        return f"Took back {n} move{'s' if n != 1 else ''} (column{'s' if n != 1 else ''} {cols})."
    if isinstance(event, GameEnded):
        return describe_outcome(event.outcome, names)
    raise TypeError(f"unknown event {event!r}")
