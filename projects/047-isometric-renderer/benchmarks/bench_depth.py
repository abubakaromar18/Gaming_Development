"""Depth-sort cost vs. scene size: naive key sort vs. topological sort.

    python benchmarks/bench_depth.py

Scenes are generated worlds (terrain columns + buildings + trees + units),
sorted without culling, so the numbers are worst cases for a full-map view.
"""
from __future__ import annotations

import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from isorender.core import Orientation, Projection, World, WorldConfig, collect_items, sort_naive, sort_topological  # noqa: E402

REPEATS = 5


def best_ms(fn) -> float:
    best = float("inf")
    for _ in range(REPEATS):
        start = time.perf_counter()
        fn()
        best = min(best, (time.perf_counter() - start) * 1000)
    return best


def main() -> None:
    projection = Projection()
    print(f"{'map':>7} {'items':>6} {'pairs tested':>13} {'all pairs':>11} {'edges':>7} {'naive ms':>9} {'topo ms':>8}")
    for size in (16, 24, 32, 48, 64):
        config = WorldConfig(width=size, height=size, building_count=size // 4, unit_count=size // 2)
        world = World.generate(config, random.Random(size))
        items = collect_items(world, Orientation(0, size, size), projection)
        _, stats = sort_topological(items, projection)
        naive = best_ms(lambda: sort_naive(items))
        topo = best_ms(lambda: sort_topological(items, projection))
        n = len(items)
        print(f"{size:>4}x{size:<2} {n:>6} {stats.pairs_tested:>13} {n * (n - 1) // 2:>11} {stats.edges:>7} {naive:>9.2f} {topo:>8.1f}")


if __name__ == "__main__":
    main()
