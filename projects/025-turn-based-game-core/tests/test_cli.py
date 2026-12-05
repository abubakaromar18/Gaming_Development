import pytest

from connectfour.core import Board, Disc, EndReason, MoveRejected, Outcome
from connectfour.platform.cli import main
from connectfour.platform.render import describe_event, describe_outcome, render_board


class Script:
    """Scripted stdin plus captured stdout and a fake clock."""

    def __init__(self, lines, step=1.0):
        self.lines = list(lines)
        self.out = []
        self.now = 0.0
        self.step = step
        self.prompts = []

    def read(self, prompt):
        self.prompts.append(prompt)
        self.now += self.step  # each typed line "takes" step seconds
        return self.lines.pop(0) if self.lines else None

    def write(self, text):
        self.out.append(text)

    def clock(self):
        return self.now

    @property
    def text(self):
        return "\n".join(self.out)


def run(argv, lines=(), step=1.0):
    script = Script(lines, step)
    code = main(argv, read_line=script.read, write=script.write, clock=script.clock)
    return code, script


def test_render_board_draws_discs_and_highlights():
    board = Board.from_moves("4")
    text = render_board(board, highlight=((3, 0),))
    lines = text.splitlines()
    assert lines[0].split() == list("1234567")
    assert "[X]" in lines[-2]
    assert lines[-1].startswith(" +")
    assert len(lines) == 6 + 2


def test_describe_outcomes():
    names = {Disc.RED: "Ann", Disc.YELLOW: "Bo"}
    assert "Draw" in describe_outcome(Outcome(EndReason.DRAW), names)
    assert "Bo resigned" in describe_outcome(Outcome(EndReason.RESIGN, Disc.RED), names)
    assert "ran out of time" in describe_outcome(Outcome(EndReason.TIMEOUT, Disc.YELLOW), names)
    assert describe_event(MoveRejected(Disc.RED, 9, "nope"), names) == "Move rejected: nope."


def test_hot_seat_game_to_a_win():
    code, s = run(
        ["--red", "human", "--yellow", "human", "--seed", "1"],
        ["1", "2", "1", "2", "1", "2", "1"],
    )
    assert code == 0
    assert "Human Red (X) wins with 4 in a row!" in s.text
    assert "[X]" in s.text


def test_human_vs_ai_with_bad_input_undo_hint_and_resign():
    code, s = run(
        ["--seed", "7", "--depth", "3"],
        ["9", "banana", "4", "u", "u", "h", "4", "r"],
    )
    assert code == 0
    assert "Move rejected: column 9 is off the board" in s.text
    assert "Commands:" in s.text
    assert "Took back 2 moves" in s.text
    assert "Can't take back" in s.text
    assert "Hint: column" in s.text
    assert "Human Red resigned" in s.text


def test_turn_clock_auto_plays_for_a_slow_human():
    # Every line "takes" 10 s against a 5 s limit, so RED's move is forced.
    code, s = run(
        ["--seed", "3", "--yellow", "human", "--time-limit", "5"],
        ["4", "r"],
        step=10.0,
    )
    assert "ran out of time: a random move is played" in s.text
    assert "auto-played on timeout" in s.text
    assert "input ignored" in s.text
    assert "[5s left]" in s.prompts[0]


def test_timeout_forfeit_policy():
    code, s = run(
        ["--seed", "3", "--yellow", "human", "--time-limit", "5", "--timeout", "forfeit"],
        ["4"],
        step=10.0,
    )
    assert code == 0
    assert "Human Red ran out of time. Human Yellow (O) wins." in s.text


def test_input_closed_exits_nonzero():
    code, s = run(["--seed", "1"], [])
    assert code == 1
    assert "Input closed" in s.text


def test_ai_vs_ai_game_runs_to_completion():
    code, s = run(["--red", "ai", "--yellow", "random", "--depth", "3", "--seed", "2"])
    assert code == 0
    assert "wins" in s.text or "Draw" in s.text


def test_match_mode_tallies_and_is_reproducible():
    argv = ["--red", "ai", "--yellow", "random", "--depth", "2", "--games", "4", "--seed", "10"]
    _, first = run(argv)
    _, second = run(argv)
    assert first.out == second.out
    assert first.out[-1].strip().startswith("ai (red)")
    assert sum(line.startswith("game") for line in first.out) == 4


def test_match_mode_refuses_humans(capsys):
    with pytest.raises(SystemExit):
        main(["--games", "3"])
    assert "two computer players" in capsys.readouterr().err


def test_invalid_board_config_reports_error():
    code, s = run(["--columns", "1", "--seed", "1"])
    assert code == 2
    assert s.out[-1].startswith("error: columns must be")


def test_custom_board_and_first_player():
    code, s = run(
        ["--columns", "5", "--rows", "4", "--connect", "3", "--first", "yellow",
         "--red", "human", "--yellow", "human", "--seed", "1"],
        ["1", "2", "1", "2", "1"],
    )
    assert "Human Yellow (O) wins with 3 in a row!" in s.text
    assert s.prompts[0].startswith("Human Yellow")
