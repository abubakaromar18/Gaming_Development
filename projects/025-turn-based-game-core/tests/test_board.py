import pytest

from connectfour.core import Board, BoardConfig, ConfigError, Disc, IllegalMoveError


def test_discs_stack_from_the_bottom():
    board = Board()
    assert board.drop(3, Disc.RED) == 0
    assert board.drop(3, Disc.YELLOW) == 1
    assert board.cell(3, 0) is Disc.RED
    assert board.cell(3, 1) is Disc.YELLOW
    assert board.cell(3, 2) is None
    assert board.height(3) == 2


def test_full_column_rejects_drop_and_leaves_legal_moves():
    board = Board()
    for i in range(6):
        board.drop(0, Disc.RED if i % 2 == 0 else Disc.YELLOW)
    assert board.is_column_full(0)
    assert 0 not in board.legal_moves()
    with pytest.raises(IllegalMoveError, match="full"):
        board.drop(0, Disc.RED)


@pytest.mark.parametrize("column", [-1, 7, 100])
def test_off_board_columns_are_illegal(column):
    with pytest.raises(IllegalMoveError, match="off the board"):
        Board().drop(column, Disc.RED)


@pytest.mark.parametrize("column", ["3", 2.0, True, None])
def test_non_int_columns_are_illegal(column):
    with pytest.raises(IllegalMoveError, match="must be an int"):
        Board().drop(column, Disc.RED)


def test_lift_is_the_inverse_of_drop():
    board = Board()
    board.drop(2, Disc.RED)
    assert board.lift(2) is Disc.RED
    assert board.disc_count == 0
    with pytest.raises(IllegalMoveError, match="empty"):
        board.lift(2)


def test_off_board_cells_read_as_empty():
    board = Board()
    assert board.cell(-1, 0) is None
    assert board.cell(0, 6) is None


def test_horizontal_win_detected_from_any_disc_in_the_line():
    board = Board()
    for c in range(4):
        board.drop(c, Disc.RED)
    expected = ((0, 0), (1, 0), (2, 0), (3, 0))
    for c in range(4):
        assert board.winning_line(c, 0) == expected


def test_vertical_win():
    board = Board()
    for _ in range(4):
        board.drop(5, Disc.YELLOW)
    assert board.winning_line(5, 3) == ((5, 0), (5, 1), (5, 2), (5, 3))


def test_rising_diagonal_win():
    # X on (0,0) (1,1) (2,2) (3,3)
    board = Board.from_moves("12233434474")
    assert board.cell(3, 3) is Disc.RED
    assert board.winning_line(3, 3) == ((0, 0), (1, 1), (2, 2), (3, 3))


def test_falling_diagonal_win():
    # Mirror of the rising case: X on (6,0) (5,1) (4,2) (3,3)
    board = Board.from_moves("76655454414")
    assert board.winning_line(3, 3) == ((3, 3), (4, 2), (5, 1), (6, 0))


def test_three_in_a_row_is_not_a_win():
    board = Board()
    for c in range(3):
        board.drop(c, Disc.RED)
    board.drop(3, Disc.YELLOW)
    assert board.winning_line(2, 0) is None


def test_lines_do_not_wrap_around_board_edges():
    # Column-major storage must not let a line run off one column into the next.
    board = Board()
    for c in (5, 6):
        board.drop(c, Disc.RED)
    for _ in range(5):
        board.drop(0, Disc.YELLOW)
    board.drop(0, Disc.RED)  # top of column 0
    board.drop(1, Disc.RED)
    assert board.winning_line(6, 0) is None
    assert board.winning_line(0, 5) is None


def test_five_in_a_row_returns_the_whole_run():
    board = Board()
    for c in (0, 1, 3, 4):
        board.drop(c, Disc.RED)
    board.drop(2, Disc.RED)
    assert board.winning_line(2, 0) == tuple((c, 0) for c in range(5))


def test_custom_connect_length():
    board = Board(BoardConfig(columns=5, rows=4, connect=3))
    for c in range(3):
        board.drop(c, Disc.RED)
    assert board.winning_line(1, 0) is not None


@pytest.mark.parametrize(
    "kwargs",
    [{"columns": 1}, {"rows": 17}, {"connect": 1}, {"columns": 4, "rows": 4, "connect": 5}],
)
def test_bad_config_is_rejected(kwargs):
    with pytest.raises(ConfigError):
        BoardConfig(**kwargs)


def test_copy_is_independent():
    board = Board.from_moves("44")
    clone = board.copy()
    clone.drop(0, Disc.RED)
    assert board.cell(0, 0) is None
    assert clone.cell(3, 1) is Disc.YELLOW


def test_flat_layout_is_column_major():
    board = Board.from_moves("12")
    flat = board.flat()
    assert len(flat) == 42
    assert flat[0] is Disc.RED  # column 0, row 0
    assert flat[6] is Disc.YELLOW  # column 1, row 0
    assert flat[1] is None


def test_rows_top_down_puts_bottom_row_last():
    rows = Board.from_moves("1").rows_top_down()
    assert rows[-1][0] is Disc.RED
    assert all(cell is None for cell in rows[0])
