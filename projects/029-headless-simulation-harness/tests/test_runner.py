import pytest
from toy_games import CoinGame

from simharness.core.harness import SimConfig, plan_matches, run_simulation
from simharness.core.rng import derive_seed, splitmix64
from simharness.platform.executors import ProcessExecutor, SerialExecutor, make_executor


def test_derived_seeds_are_deterministic_and_distinct():
    assert derive_seed(1, 5) == derive_seed(1, 5)
    seeds = {derive_seed(1, i) for i in range(10_000)}
    assert len(seeds) == 10_000
    assert derive_seed(1, 5) != derive_seed(2, 5)
    assert derive_seed(1, 2, 3) != derive_seed(1, 3, 2)
    assert 0 <= splitmix64(2**64 - 1) < 2**64


def test_plan_covers_every_ordered_pairing(random_pair):
    game = CoinGame()
    jobs = plan_matches(game, game.entrants(), random_pair, SimConfig(matches_per_pairing=4))
    assert len(jobs) == 3 * 3 * 4
    assert [j.index for j in jobs] == list(range(len(jobs)))
    pairs = {j.lineup for j in jobs}
    assert ("Red", "Blue") in pairs and ("Blue", "Red") in pairs and ("Red", "Red") in pairs
    assert len({j.seed for j in jobs}) == len(jobs)


def test_plan_can_skip_mirrors(random_pair):
    game = CoinGame()
    jobs = plan_matches(game, game.entrants(), random_pair, SimConfig(matches_per_pairing=2, include_mirrors=False))
    assert len(jobs) == 3 * 2 * 2
    assert all(a != b for a, b in (j.lineup for j in jobs))


def test_plan_is_reproducible(random_pair):
    game = CoinGame()
    cfg = SimConfig(master_seed=9, matches_per_pairing=3)
    first = [(j.seed, j.lineup) for j in plan_matches(game, game.entrants(), random_pair, cfg)]
    second = [(j.seed, j.lineup) for j in plan_matches(game, game.entrants(), random_pair, cfg)]
    assert first == second


@pytest.mark.parametrize(
    "entrants, message",
    [([], "at least one"), (["Red", "Red"], "duplicate"), (["Red", "Purple"], "unknown entrants")],
)
def test_plan_rejects_bad_entrants(random_pair, entrants, message):
    with pytest.raises(ValueError, match=message):
        plan_matches(CoinGame(), entrants, random_pair, SimConfig())


@pytest.mark.parametrize("field", ["matches_per_pairing", "max_turns"])
def test_config_validation(field):
    with pytest.raises(ValueError, match=field):
        SimConfig(**{field: 0})


def test_run_uses_the_injected_clock(executor, clock, random_pair):
    game = CoinGame()
    cfg = SimConfig(matches_per_pairing=5)
    run = run_simulation(plan_matches(game, game.entrants(), random_pair, cfg), cfg, executor, clock)
    assert run.elapsed_seconds == 2.5
    assert run.matches_per_second == pytest.approx(45 / 2.5)


def test_results_are_sorted_by_index_even_if_the_executor_reorders(clock, random_pair):
    class ReversingExecutor:
        def map(self, fn, items):
            return reversed([fn(i) for i in items])

    game = CoinGame()
    cfg = SimConfig(matches_per_pairing=3)
    run = run_simulation(plan_matches(game, game.entrants(), random_pair, cfg), cfg, ReversingExecutor(), clock)
    assert [r.index for r in run.results] == list(range(27))


def test_process_pool_gives_identical_results_to_serial(duel, greedy_pair, clock):
    cfg = SimConfig(master_seed=4, matches_per_pairing=15)
    jobs = plan_matches(duel, duel.entrants(), greedy_pair, cfg)
    serial = run_simulation(jobs, cfg, SerialExecutor(), clock).results
    parallel = run_simulation(jobs, cfg, ProcessExecutor(workers=3), clock).results
    assert serial == parallel


def test_executor_factory_and_validation():
    assert isinstance(make_executor(1), SerialExecutor)
    assert isinstance(make_executor(4), ProcessExecutor)
    assert ProcessExecutor(2).map(abs, []) == []
    with pytest.raises(ValueError):
        ProcessExecutor(0)
