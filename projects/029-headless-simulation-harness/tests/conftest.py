import random

import pytest

from simharness.core.duel import DuelGame, GreedyAgent
from simharness.core.harness import RandomAgent


class InlineExecutor:
    """The minimal Executor: plain ``map`` in this process."""

    def map(self, fn, items):
        return map(fn, items)


class FakeClock:
    """Returns 10.0, 12.5, 15.0, ... so elapsed time is exactly 2.5 per call pair."""

    def __init__(self, start: float = 10.0, step: float = 2.5) -> None:
        self.now = start
        self.step = step

    def __call__(self) -> float:
        value = self.now
        self.now += self.step
        return value


@pytest.fixture
def rng():
    return random.Random(1234)


@pytest.fixture
def duel():
    return DuelGame()


@pytest.fixture
def greedy_pair():
    return (GreedyAgent(), GreedyAgent())


@pytest.fixture
def random_pair():
    return (RandomAgent(), RandomAgent())


@pytest.fixture
def executor():
    return InlineExecutor()


@pytest.fixture
def clock():
    return FakeClock()
