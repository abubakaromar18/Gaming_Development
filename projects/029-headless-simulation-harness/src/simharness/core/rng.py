"""Seed derivation for reproducible, order-independent simulations.

Every match gets its own seed, derived from the master seed and the match's
index with SplitMix64. Because the seed depends only on (master, index), match
#1734 plays out identically whether it runs first, last, on worker 3 or on its
own from the command line. That property is what makes a failure found in a
10,000-match run reproducible with a single command.
"""

from __future__ import annotations

from random import Random

_MASK64 = (1 << 64) - 1


def splitmix64(value: int) -> int:
    """One SplitMix64 step: a fast, well-mixed 64-bit hash of ``value``."""
    z = (value + 0x9E3779B97F4A7C15) & _MASK64
    z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & _MASK64
    z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & _MASK64
    return z ^ (z >> 31)


def derive_seed(root: int, *path: int) -> int:
    """Derive a child seed from ``root`` and a path of integers.

    ``derive_seed(master, 7)`` is match 7's seed; ``derive_seed(match_seed, 1)``
    is the RNG stream for seat 0's agent inside that match. Streams are
    independent, so adding a random call to an agent never shifts the game's
    dice rolls.
    """
    h = splitmix64(root & _MASK64)
    for part in path:
        h = splitmix64(h ^ (part & _MASK64))
    return h


def make_rng(seed: int) -> Random:
    """Create a seeded ``random.Random``."""
    return Random(seed)
