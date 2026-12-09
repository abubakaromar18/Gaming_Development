import pytest
from toy_games import CoinGame, CountdownGame

from simharness.core.harness import (
    BalanceThresholds,
    MatchResult,
    Outcome,
    Severity,
    SimConfig,
    analyze,
    plan_matches,
    run_simulation,
    summarize,
    wilson_interval,
)
from simharness.core.harness.stats import percentile


def result(index, lineup, outcome=Outcome.WIN, winner=0, turns=10, usage=(), detail="", symptom="", seed=None):
    return MatchResult(
        index=index,
        seed=1000 + index if seed is None else seed,
        lineup=lineup,
        agent_names=("a", "b"),
        outcome=outcome,
        winner=winner if outcome is Outcome.WIN else None,
        turns=turns,
        usage=usage,
        detail=detail,
        symptom=symptom,
    )


def simulate(game, agents, executor, clock, **config):
    cfg = SimConfig(**config)
    run = run_simulation(plan_matches(game, game.entrants(), agents, cfg), cfg, executor, clock)
    return summarize(run.results)


# --- Wilson interval ----------------------------------------------------------


def test_wilson_matches_reference_values():
    low, high = wilson_interval(50, 100)
    assert low == pytest.approx(0.4038, abs=1e-4)
    assert high == pytest.approx(0.5962, abs=1e-4)
    low, high = wilson_interval(0, 10)
    assert low == 0.0 and high == pytest.approx(0.2775, abs=1e-4)


def test_wilson_narrows_with_more_data_and_handles_edges():
    small = wilson_interval(6, 10)
    large = wilson_interval(600, 1000)
    assert (large[1] - large[0]) < (small[1] - small[0])
    assert wilson_interval(0, 0) == (0.0, 1.0)
    assert wilson_interval(10, 10)[1] == pytest.approx(1.0)
    with pytest.raises(ValueError):
        wilson_interval(11, 10)


def test_percentile_nearest_rank():
    values = list(range(1, 101))
    assert percentile(values, 0.5) == 50
    assert percentile(values, 0.95) == 95
    assert percentile([], 0.5) == 0


# --- summarize ----------------------------------------------------------------


def test_summary_counts_wins_per_entrant_and_seat():
    results = [
        result(0, ("A", "B"), winner=0),  # A wins from seat 0
        result(1, ("B", "A"), winner=1),  # A wins from seat 1
        result(2, ("B", "A"), winner=0),  # B wins from seat 0
        result(3, ("A", "A"), winner=0),  # mirror: seat stat only
        result(4, ("A", "B"), outcome=Outcome.STALEMATE, turns=200),
        result(5, ("A", "B"), outcome=Outcome.CRASH, detail="boom", symptom="boom"),
    ]
    s = summarize(results)
    assert s.total == 6
    assert s.entrant_rates["A"].successes == 2 and s.entrant_rates["A"].trials == 3
    assert s.entrant_rates["B"].successes == 1
    assert (s.seat_zero_rate.successes, s.seat_zero_rate.trials) == (3, 4)
    ab = s.matchup("B", "A")
    assert (ab.first, ab.games, ab.first_wins, ab.second_wins, ab.stalemates) == ("A", 5, 2, 1, 1)
    assert ab.rate_for("B").rate == pytest.approx(1 / 3)
    assert s.matchup("A", "A").first_rate.trials == 0
    assert s.length.count == 4 and s.length.longest == 10  # stalemates and crashes excluded
    assert [r.index for r in s.failures] == [5]
    assert s.stalemate_examples[("A", "B")] == ((1004, ("A", "B")),)


def test_summary_aggregates_action_usage():
    results = [
        result(0, ("A", "B"), usage=((("A", "hit"), 3), (("B", "heal"), 2))),
        result(1, ("B", "A"), usage=((("A", "hit"), 1), (("A", "zap"), 1))),
    ]
    assert summarize(results).usage == {"A": {"hit": 4, "zap": 1}, "B": {"heal": 2}}


# --- analyze ------------------------------------------------------------------


def test_fair_game_produces_no_findings(executor, clock, random_pair):
    game = CoinGame()
    summary = simulate(game, random_pair, executor, clock, matches_per_pairing=300)
    labels = {e: game.action_labels(e) for e in game.entrants()}
    assert analyze(summary, labels) == []


def test_identical_bugs_are_grouped_with_reproducible_seeds(executor, clock, random_pair):
    summary = simulate(CountdownGame(bug="crash"), random_pair, executor, clock, matches_per_pairing=100)
    bugs = [f for f in analyze(summary, {}) if f.severity is Severity.BUG]
    assert len(bugs) == 1  # dozens of crashes, one root cause
    assert bugs[0].category == "crash"
    count = len(summary.failures)
    assert bugs[0].message.startswith(f"{count} match(es): ZeroDivisionError")
    assert f"seed {summary.failures[0].seed} " in bugs[0].message


def test_lopsided_entrant_and_hard_counter_are_flagged():
    results = []
    for i in range(400):
        lineup = ("Tank", "Glass") if i % 2 else ("Glass", "Tank")
        tank_seat = lineup.index("Tank")
        winner = tank_seat if i % 10 else 1 - tank_seat  # Tank wins 90%
        results.append(result(i, lineup, winner=winner))
    findings = analyze(summarize(results), {})
    by_category = {f.category: f for f in findings}
    assert "Tank looks overpowered" in [f.message.split(":")[0] for f in findings if f.subject == "Tank"]
    assert any(f.subject == "Glass" and "underpowered" in f.message for f in findings)
    assert by_category["hard-counter"].subject == "Tank vs Glass"


def test_small_samples_do_not_raise_warnings():
    # 4 of 5 is 80%, but the interval is far too wide to call it imbalance.
    results = [result(i, ("A", "B"), winner=0 if i < 4 else 1) for i in range(5)]
    assert analyze(summarize(results), {}) == []


def test_seat_advantage_is_detected():
    results = [result(i, ("A", "B") if i % 2 else ("B", "A"), winner=0 if i % 3 else 1) for i in range(900)]
    findings = analyze(summarize(results), {})
    assert [f.category for f in findings] == ["seat-advantage"]
    assert "moving first" in findings[0].message


def test_stalemates_and_dead_content_are_flagged():
    results = [result(i, ("A", "B"), usage=((("A", "hit"), 99), (("A", "dance"), 1))) for i in range(50)]
    results += [result(50 + i, ("A", "B"), outcome=Outcome.STALEMATE) for i in range(5)]
    findings = analyze(summarize(results), {"A": ["hit", "dance", "unused"]})
    categories = [(f.category, f.subject) for f in findings]
    assert ("stalemate", "A vs B") in categories
    assert ("dead-content", "A:dance") in categories
    assert ("dead-content", "A:unused") in categories
    assert ("dead-content", "A:hit") not in categories
    stalemate = next(f for f in findings if f.category == "stalemate")
    assert "Reproduce: seed 1050 (A vs B)" in stalemate.message


def test_thresholds_are_validated():
    with pytest.raises(ValueError, match="entrant_tolerance"):
        BalanceThresholds(entrant_tolerance=1.5)
