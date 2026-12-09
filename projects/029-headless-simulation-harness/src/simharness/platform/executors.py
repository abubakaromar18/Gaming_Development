"""Executors: how matches get scheduled onto CPUs.

The core only depends on the ``map(fn, items)`` shape, so switching from one
process to all cores is a constructor argument and never changes results.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from concurrent.futures import ProcessPoolExecutor
from typing import TypeVar

T = TypeVar("T")
R = TypeVar("R")


class SerialExecutor:
    """Runs everything in this process. Simplest to debug and profile."""

    def map(self, fn: Callable[[T], R], items: Iterable[T]) -> list[R]:
        return [fn(item) for item in items]


class ProcessExecutor:
    """Spreads work over ``workers`` processes.

    Matches are independent and CPU-bound, which is the ideal case for
    processes (threads would serialize on the GIL). Work is sent in chunks so
    the per-task pickling overhead is paid a few hundred times, not once per
    match.
    """

    def __init__(self, workers: int, chunks_per_worker: int = 8) -> None:
        if workers < 1:
            raise ValueError("workers must be at least 1")
        self.workers = workers
        self.chunks_per_worker = chunks_per_worker

    def map(self, fn: Callable[[T], R], items: Iterable[T]) -> list[R]:
        items = list(items)
        if not items:
            return []
        chunksize = max(1, len(items) // (self.workers * self.chunks_per_worker))
        with ProcessPoolExecutor(max_workers=self.workers) as pool:
            return list(pool.map(fn, items, chunksize=chunksize))


def make_executor(workers: int) -> SerialExecutor | ProcessExecutor:
    return SerialExecutor() if workers == 1 else ProcessExecutor(workers)
