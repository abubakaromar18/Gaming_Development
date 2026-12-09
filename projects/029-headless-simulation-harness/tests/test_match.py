from toy_games import CheatingAgent, CountdownGame

from simharness.core.duel import DuelGame
from simharness.core.harness import MatchJob, Outcome, RandomAgent, run_match


def job(game, seed=7, agents=None, max_turns=100, lineup=("Alpha", "Beta"), trace=False):
    return MatchJob(
        index=0,
        seed=seed,
        lineup=lineup,
        game=game,
        agents=agents or (RandomAgent(), RandomAgent()),
        max_turns=max_turns,
        record_trace=trace,
    )


def first_seed_with(game, outcome, seeds=range(500)):
    for seed in seeds:
        result = run_match(job(game, seed=seed))
        if result.outcome is outcome:
            return result
    raise AssertionError(f"no seed produced {outcome}")


def test_healthy_game_finishes_with_a_winner_and_counts_usage():
    result = run_match(job(CountdownGame()))
    assert result.outcome is Outcome.WIN
    assert result.winner in (0, 1)
    assert result.winner_name == ("Alpha", "Beta")[result.winner]
    used = sum(count for _, count in result.usage)
    assert used == result.turns
    assert {entrant for (entrant, _), _ in result.usage} <= {"Alpha", "Beta"}


def test_same_seed_same_match_different_seed_different_match(duel, greedy_pair):
    a = run_match(job(duel, seed=99, agents=greedy_pair, lineup=("Mage", "Rogue"), trace=True))
    b = run_match(job(duel, seed=99, agents=greedy_pair, lineup=("Mage", "Rogue"), trace=True))
    assert a == b
    others = {
        run_match(job(duel, seed=s, agents=greedy_pair, lineup=("Mage", "Rogue"), trace=True)).trace for s in range(5)
    }
    assert len(others) > 1


def test_crash_is_recorded_not_raised_and_reproduces_from_its_seed():
    game = CountdownGame(bug="crash")
    crash = first_seed_with(game, Outcome.CRASH)
    assert crash.outcome.is_bug
    assert crash.detail.startswith("ZeroDivisionError")
    assert "toy_games.py" in crash.detail and "in apply" in crash.detail
    assert crash.symptom.startswith("ZeroDivisionError at toy_games.py:")
    assert "turn" not in crash.symptom  # per-match details are stripped for grouping
    assert run_match(job(game, seed=crash.seed)) == crash


def test_invariant_violation_names_the_action_that_broke_it():
    result = first_seed_with(CountdownGame(bug="invariant"), Outcome.INVARIANT)
    assert "used take2" in result.detail
    assert "counter -1 is negative" in result.detail
    assert result.symptom == "after take2: counter N is negative"


def test_dead_end_is_reported_as_stuck():
    result = first_seed_with(CountdownGame(bug="stuck"), Outcome.STUCK)
    assert "no legal actions" in result.detail


def test_endless_game_hits_the_turn_cap():
    result = run_match(job(CountdownGame(bug="loop"), max_turns=50))
    assert result.outcome is Outcome.STALEMATE
    assert result.turns == 50
    assert not result.outcome.is_bug  # a stalemate is a design problem, not a crash


def test_draw_is_a_legitimate_result():
    result = run_match(job(CountdownGame(bug="draw")))
    assert result.outcome is Outcome.DRAW
    assert result.winner is None


def test_agent_returning_an_unoffered_action_is_caught():
    result = run_match(job(CountdownGame(), agents=(CheatingAgent(), RandomAgent())))
    assert result.outcome is Outcome.ILLEGAL
    assert "'teleport'" in result.detail
    assert result.turns == 0


def test_invariants_are_checked_after_setup():
    class BrokenSetup(CountdownGame):
        def new_match(self, lineup, rng):
            state = super().new_match(lineup, rng)
            state.counter = -5
            return state

    result = run_match(job(BrokenSetup()))
    assert result.outcome is Outcome.INVARIANT
    assert result.detail.startswith("after setup")


def test_trace_records_every_turn_for_reproduction(duel, greedy_pair):
    result = run_match(job(duel, seed=3, agents=greedy_pair, lineup=("Knight", "Cleric"), trace=True))
    assert result.trace[0].startswith("start")
    assert len(result.trace) == result.turns + 1
    assert all("Knight" in line and "Cleric" in line for line in result.trace)


def test_unknown_hero_becomes_a_crash_result_not_an_exception():
    result = run_match(job(DuelGame(), lineup=("Knight", "Nobody")))
    assert result.outcome is Outcome.CRASH
    assert "KeyError" in result.detail
