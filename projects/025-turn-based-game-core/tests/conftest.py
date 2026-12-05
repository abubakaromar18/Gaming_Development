import random

import pytest

from connectfour.core import BoardConfig, Game


@pytest.fixture
def rng():
    return random.Random(1234)


@pytest.fixture
def game():
    return Game()


@pytest.fixture
def small_config():
    """Connect Three on 4x4: small enough to search exhaustively."""
    return BoardConfig(columns=4, rows=4, connect=3)
