"""Command-line Connect Four.

The CLI is the "platform layer": it owns the wall clock, stdin/stdout and the
master seed, and feeds them into the pure core. Every I/O dependency is a
parameter of :func:`main`, so tests drive full games through it.
"""

from __future__ import annotations

import argparse
import random
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from ..core import (
    BoardConfig,
    Disc,
    EndReason,
    GameError,
    Game,
    GameEnded,
    HumanPlayer,
    MovePlayed,
    MovesUndone,
    NegamaxPlayer,
    Player,
    RandomPlayer,
    TimeoutPolicy,
    TurnConfig,
    TurnManager,
)
from .render import describe_event, render_board

ReadLine = Callable[[str], "str | None"]
Write = Callable[[str], None]
Clock = Callable[[], float]

HELP = "Commands: 1-9 drop a disc · u take back · h hint · r resign · ? help"
HINT_DEPTH = 6


def _player_rng(seed: int, label: str) -> random.Random:
    """An independent, reproducible stream per consumer derived from the master seed.

    Separate streams mean adding a random call in one player can't shift the
    choices of another, which keeps recorded seeds replayable.
    """
    return random.Random(f"{seed}:{label}")


def make_player(kind: str, disc: Disc, depth: int, seed: int) -> Player:
    rng = _player_rng(seed, disc.name)
    if kind == "human":
        return HumanPlayer(f"Human {disc.name.title()}")
    if kind == "random":
        return RandomPlayer(rng, f"Random {disc.name.title()}")
    if kind == "ai":
        return NegamaxPlayer(depth, rng, f"AI {disc.name.title()} (depth {depth})")
    raise ValueError(f"unknown player kind {kind!r}")


@dataclass
class Session:
    """Everything needed to run one game."""

    manager: TurnManager
    names: dict[Disc, str]

    @classmethod
    def create(cls, args: argparse.Namespace, seed: int) -> Session:
        config = BoardConfig(args.columns, args.rows, args.connect)
        game = Game(config, first=Disc[args.first.upper()])
        players = {
            Disc.RED: make_player(args.red, Disc.RED, args.depth, seed),
            Disc.YELLOW: make_player(args.yellow, Disc.YELLOW, args.depth, seed),
        }
        turn_config = TurnConfig(args.time_limit, TimeoutPolicy(args.timeout))
        manager = TurnManager(game, players, _player_rng(seed, "turns"), turn_config)
        return cls(manager, {d: p.name for d, p in players.items()})


def play_interactive(session: Session, read_line: ReadLine, write: Write, clock: Clock, seed: int) -> int:
    """Run one game with board output and (for human seats) prompts. Returns an exit code."""
    manager = session.manager
    game = manager.game

    def show_events(events) -> None:
        redraw = False
        for event in events:
            text = describe_event(event, session.names)
            if text:
                write(text)
            redraw |= isinstance(event, (MovePlayed, MovesUndone))
            if isinstance(event, GameEnded) and event.outcome.reason is EndReason.CONNECT:
                write(render_board(game.board, event.outcome.line))
                redraw = False
        if redraw:
            write(render_board(game.board))

    write(f"Seed {seed} · {session.names[Disc.RED]} (X) vs {session.names[Disc.YELLOW]} (O)")
    write(render_board(game.board))
    show_events(manager.start())
    last = clock()

    while not manager.is_over:
        seat = manager.current_disc
        player = manager.current_player
        if isinstance(player, HumanPlayer) and not player.has_pending:
            remaining = manager.time_remaining
            clock_note = f" [{remaining:.0f}s left]" if remaining is not None else ""
            ply_before = game.ply
            line = read_line(f"{player.name} ({seat.symbol}){clock_note} > ")
            if line is None:
                write("Input closed; leaving the game.")
                return 1
            # input() blocks, so the core couldn't tick while we waited.
            # Catch the clock up first: if the turn expired while the player
            # was typing, the timeout wins and the late input is dropped.
            now = clock()
            show_events(manager.update(now - last))
            last = now
            if manager.is_over or game.ply != ply_before:
                write("(input ignored: the turn clock ran out)")
                continue
            command = line.strip().lower()
            if command.isdigit():
                player.submit(int(command) - 1)
            elif command in ("u", "undo"):
                try:
                    show_events(manager.takeback(seat))
                except GameError as err:
                    write(f"Can't take back: {err}.")
                continue
            elif command in ("h", "hint"):
                hint = NegamaxPlayer(HINT_DEPTH, random.Random(0)).search(game)
                cols = ", ".join(str(c + 1) for c in hint.best_moves)
                write(f"Hint: column {cols}.")
                continue
            elif command in ("r", "resign"):
                show_events(manager.resign(seat))
                break
            else:
                write(HELP)
                continue
        now = clock()
        show_events(manager.update(now - last))
        last = now
    return 0


def play_match(args: argparse.Namespace, seed: int, write: Write) -> int:
    """Play ``--games`` computer-only games and print a tally.

    Game ``i`` uses seed ``seed + i``, so any single game can be replayed
    interactively with ``--seed``.
    """
    tally = {"red": 0, "yellow": 0, "draw": 0}
    for i in range(args.games):
        session = Session.create(args, seed + i)
        manager = session.manager
        while not manager.is_over:
            manager.update(0.0)
        outcome = manager.game.outcome
        key = "draw" if outcome.winner is None else outcome.winner.name.lower()
        tally[key] += 1
        write(f"game {i + 1:>3} (seed {seed + i}): {key:<6} in {manager.game.ply} plies  {manager.game.move_string()}")
    write(f"\n{args.red} (red) {tally['red']} · {args.yellow} (yellow) {tally['yellow']} · draws {tally['draw']}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="connectfour", description="Connect Four on a turn-based game core.")
    kinds = ("human", "random", "ai")
    p.add_argument("--red", choices=kinds, default="human", help="who plays X (default: human)")
    p.add_argument("--yellow", choices=kinds, default="ai", help="who plays O (default: ai)")
    p.add_argument("--first", choices=("red", "yellow"), default="red", help="who moves first")
    p.add_argument("--depth", type=int, default=5, help="AI search depth in plies (default: 5)")
    p.add_argument("--seed", type=int, help="master seed; printed so any game can be replayed")
    p.add_argument("--time-limit", type=float, help="seconds per turn (default: unlimited)")
    p.add_argument("--timeout", choices=[t.value for t in TimeoutPolicy], default="random",
                   help="what a timeout does: play a random move or forfeit")
    p.add_argument("--columns", type=int, default=7)
    p.add_argument("--rows", type=int, default=6)
    p.add_argument("--connect", type=int, default=4)
    p.add_argument("--games", type=int, default=0,
                   help="play N computer-only games and print a tally instead of the board")
    return p


def _stdin_reader(prompt: str) -> str | None:
    try:
        return input(prompt)
    except EOFError:
        return None


def main(
    argv: Sequence[str] | None = None,
    read_line: ReadLine = _stdin_reader,
    write: Write = print,
    clock: Clock = time.monotonic,
) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    seed = args.seed if args.seed is not None else random.SystemRandom().randrange(1_000_000)
    try:
        if args.games:
            if args.games < 0:
                parser.error("--games must be positive")
            if "human" in (args.red, args.yellow):
                parser.error("--games needs two computer players (--red/--yellow random or ai)")
            return play_match(args, seed, write)
        return play_interactive(Session.create(args, seed), read_line, write, clock, seed)
    except GameError as err:
        write(f"error: {err}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
