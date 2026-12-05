import random

import pytest

from connectfour.core import (
    BoardConfig,
    Disc,
    EndReason,
    Game,
    GameError,
    GameOverError,
    IllegalMoveError,
)


def test_players_alternate_starting_with_first(game):
    assert game.to_move is Disc.RED
    game.play(3)
    assert game.to_move is Disc.YELLOW
    assert Game(first=Disc.YELLOW).to_move is Disc.YELLOW


def test_move_records_capture_ply_disc_and_landing_row(game):
    game.play(3)
    rec = game.play(3)
    assert (rec.ply, rec.disc, rec.column, rec.row) == (1, Disc.YELLOW, 3, 1)
    assert game.move_string() == "44"


def test_illegal_move_does_not_pass_the_turn(game):
    with pytest.raises(IllegalMoveError):
        game.play(9)
    assert game.to_move is Disc.RED
    assert game.ply == 0


def test_connect_four_ends_the_game():
    game = Game.from_moves("1213141")
    assert game.is_over
    assert game.outcome.reason is EndReason.CONNECT
    assert game.outcome.winner is Disc.RED
    assert game.outcome.line == ((0, 0), (0, 1), (0, 2), (0, 3))
    assert game.legal_moves() == ()
    with pytest.raises(GameOverError):
        game.play(2)


def test_full_board_without_a_line_is_a_draw():
    # Fill columns in pairs with alternating colours, flipping parity halfway
    # up, so no line of four ever forms.
    moves = "121212343434565656" + "212121434343656565" + "777777"
    game = Game.from_moves(moves)
    assert game.board.is_full()
    assert game.outcome.is_draw
    assert game.outcome.winner is None


def test_undo_restores_turn_board_and_reopens_finished_game():
    game = Game.from_moves("1213141")
    rec = game.undo()
    assert rec.column == 0 and rec.disc is Disc.RED
    assert not game.is_over
    assert game.to_move is Disc.RED
    assert game.board.height(0) == 3


def test_undo_with_no_history_is_illegal(game):
    with pytest.raises(IllegalMoveError):
        game.undo()


def test_forfeit_awards_the_other_player_and_blocks_undo(game):
    game.play(3)
    outcome = game.forfeit(Disc.YELLOW, EndReason.RESIGN)
    assert outcome.winner is Disc.RED
    assert game.is_over
    with pytest.raises(GameOverError):
        game.undo()
    with pytest.raises(GameOverError):
        game.forfeit(Disc.RED, EndReason.TIMEOUT)


def test_forfeit_rejects_non_forfeit_reasons(game):
    with pytest.raises(GameError):
        game.forfeit(Disc.RED, EndReason.DRAW)


def test_copy_is_independent(game):
    game.play(3)
    clone = game.copy()
    clone.play(4)
    assert game.ply == 1 and clone.ply == 2
    assert game.board.cell(4, 0) is None


def test_play_then_undo_round_trips_every_position():
    game = Game(BoardConfig(columns=4, rows=4, connect=3))
    before = game.board.flat()
    for column in game.legal_moves():
        game.play(column)
        game.undo()
        assert game.board.flat() == before
        assert game.to_move is Disc.RED


def _brute_force_winner(board):
    """Scan every cell and direction; the slow, obviously-correct reference."""
    cfg = board.config
    for c in range(cfg.columns):
        for r in range(cfg.rows):
            disc = board.cell(c, r)
            if disc is None:
                continue
            for dc, dr in ((1, 0), (0, 1), (1, 1), (1, -1)):
                if all(board.cell(c + dc * i, r + dr * i) is disc for i in range(cfg.connect)):
                    return disc
    return None


@pytest.mark.parametrize("config", [BoardConfig(), BoardConfig(9, 7, 5), BoardConfig(4, 4, 3)])
def test_incremental_win_detection_matches_brute_force_over_random_games(config):
    rng = random.Random(2024)
    for _ in range(300):
        game = Game(config)
        while True:
            # Before the game ends there must be no line anywhere on the board.
            assert _brute_force_winner(game.board) is None
            game.play(rng.choice(game.legal_moves()))
            if game.is_over:
                break
        expected = _brute_force_winner(game.board)
        assert game.outcome.winner is expected
        if expected is None:
            assert game.board.is_full()
