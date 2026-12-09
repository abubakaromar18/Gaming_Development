"""The harness pointed at its own game: large seeded runs that must come back clean.

These are the tests a team would run nightly. Random agents reach strange
states (empty energy, stacked statuses, long matches) that sensible play
avoids, so they are the bug hunt; greedy agents are the balance check.
"""

import json
from pathlib import Path

import pytest

from simharness.core.duel import DuelGame, GreedyAgent, ruleset_from_dict
from simharness.core.harness import Outcome, RandomAgent, SimConfig, analyze, plan_matches, run_simulation, summarize
from simharness.platform.executors import ProcessExecutor

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"


def simulate(game, agents, clock, executor, **config):
    cfg = SimConfig(**config)
    run = run_simulation(plan_matches(game, game.entrants(), agents, cfg), cfg, executor, clock)
    return summarize(run.results)


@pytest.mark.slow
@pytest.mark.parametrize("roster", [None, "roster_v1_launch.json"])
def test_random_play_finds_no_bugs(roster, clock):
    game = DuelGame() if roster is None else DuelGame(ruleset_from_dict(json.loads((EXAMPLES / roster).read_text())))
    summary = simulate(
        game, (RandomAgent(), RandomAgent()), clock, ProcessExecutor(2), master_seed=2026, matches_per_pairing=250
    )
    assert summary.total == 4000
    assert summary.failures == ()
    assert not any(o.is_bug for o in summary.outcomes)


@pytest.mark.slow
def test_tuned_roster_is_balanced_under_greedy_play(clock):
    game = DuelGame()
    summary = simulate(
        game, (GreedyAgent(), GreedyAgent()), clock, ProcessExecutor(2), master_seed=1, matches_per_pairing=300
    )
    assert summary.outcomes == {Outcome.WIN: 4800}
    assert analyze(summary, {e: game.action_labels(e) for e in game.entrants()}) == []
