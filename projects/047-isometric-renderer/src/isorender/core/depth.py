"""Depth sorting for isometric scenes.

Isometric renderers usually have no depth buffer: sprites are painted back to
front (the painter's algorithm), so the whole problem is choosing the order.

Naive approach: give each item one number, typically x + y of its center or
anchor tile, and sort. That is exact for things that fit inside one tile, and
wrong for anything long. A 6x1 wall has a single key, but a unit standing
near its far end can be behind it while having a larger key.

Topological approach (used here): two boxes only need an order if their
screen silhouettes overlap. When they do, and they don't interpenetrate, some
axis-aligned plane separates them, and whichever box is on the camera side
of that plane (+x, +y, or +z) is in front. Those pairwise "A behind B" facts
form a directed graph; a topological sort of it is a correct painter's order.

Cost control: comparing every pair is O(n^2). A uniform spatial hash over the
screen rectangles limits comparisons to items that land in the same bucket.
"""
from __future__ import annotations

import heapq
from dataclasses import dataclass, field
from typing import Generic, TypeVar

from .geometry import Box3
from .projection import Hexagon, Projection

T = TypeVar("T")
EPS = 1e-9


@dataclass(slots=True)
class DrawItem(Generic[T]):
    """A box to paint, in view space, plus whatever the renderer needs."""

    box: Box3
    payload: T
    hexagon: Hexagon | None = field(default=None, repr=False)

    @property
    def naive_key(self) -> tuple[float, float]:
        """The single-number sort key a naive renderer would use: ground depth
        of the box center, with height as the tie-breaker."""
        cx, cy, cz = self.box.center
        return (cx + cy, cz)


@dataclass(frozen=True, slots=True)
class SortStats:
    items: int
    pairs_tested: int
    edges: int
    intersecting: int    # pairs with no separating plane (fell back to naive_key)
    cycles_broken: int


def behind(a: Box3, b: Box3) -> int:
    """-1 if ``a`` must be drawn before ``b``, +1 if after, 0 if they intersect.

    The camera looks from +x/+y/+z, so the box on the far side of any
    separating plane is behind. For boxes whose silhouettes overlap, all
    separating planes agree (otherwise one box would be both in front of and
    behind the other at the same pixel), so the first one found decides.
    """
    if a.x1 <= b.x0 + EPS:
        return -1
    if b.x1 <= a.x0 + EPS:
        return 1
    if a.y1 <= b.y0 + EPS:
        return -1
    if b.y1 <= a.y0 + EPS:
        return 1
    if a.z1 <= b.z0 + EPS:
        return -1
    if b.z1 <= a.z0 + EPS:
        return 1
    return 0


def sort_naive(items: list[DrawItem[T]]) -> list[DrawItem[T]]:
    return sorted(items, key=lambda it: it.naive_key)


def _candidate_pairs(rects: list[tuple[float, float, float, float]], bucket: float) -> set[tuple[int, int]]:
    """Index pairs whose screen rectangles share at least one hash bucket."""
    grid: dict[tuple[int, int], list[int]] = {}
    for idx, (left, top, right, bottom) in enumerate(rects):
        for gy in range(int(top // bucket), int(bottom // bucket) + 1):
            for gx in range(int(left // bucket), int(right // bucket) + 1):
                grid.setdefault((gx, gy), []).append(idx)
    pairs: set[tuple[int, int]] = set()
    for members in grid.values():
        n = len(members)
        for a in range(n):
            ia = members[a]
            for b in range(a + 1, n):
                pairs.add((ia, members[b]))
    return pairs


def sort_topological(
    items: list[DrawItem[T]], projection: Projection, bucket: float | None = None
) -> tuple[list[DrawItem[T]], SortStats]:
    """Back-to-front order honoring every overlap, plus diagnostics.

    Ties among independent items are broken by ``naive_key`` (via a heap in
    Kahn's algorithm), so the output is deterministic and close to what a
    naive sort would produce wherever the naive sort is already right.
    """
    n = len(items)
    if bucket is None:
        bucket = projection.tile_width * 2
    if bucket <= 0:
        raise ValueError("bucket size must be positive")
    for it in items:
        it.hexagon = projection.hexagon(it.box)
    rects = [projection.screen_rect(it.box) for it in items]
    keys = [(it.naive_key, idx) for idx, it in enumerate(items)]

    successors: list[list[int]] = [[] for _ in range(n)]
    indegree = [0] * n
    pairs = _candidate_pairs(rects, bucket)
    edges = intersecting = 0
    for ia, ib in pairs:
        ha, hb = items[ia].hexagon, items[ib].hexagon
        if not ha.overlaps(hb):
            continue
        order = behind(items[ia].box, items[ib].box)
        if order == 0:
            intersecting += 1
            order = -1 if keys[ia] < keys[ib] else 1
        first, second = (ia, ib) if order < 0 else (ib, ia)
        successors[first].append(second)
        indegree[second] += 1
        edges += 1

    ready = [keys[i] for i in range(n) if indegree[i] == 0]
    heapq.heapify(ready)
    placed = [False] * n
    by_key = sorted(keys)        # fallback queue for breaking cycles
    fallback = 0
    order: list[DrawItem[T]] = []
    cycles = 0
    while len(order) < n:
        if not ready:
            # Every remaining item waits on another: a cycle. Can only arise
            # from interpenetrating boxes; release the shallowest one.
            while placed[by_key[fallback][1]]:
                fallback += 1
            heapq.heappush(ready, by_key[fallback])
            indegree[by_key[fallback][1]] = 0
            cycles += 1
        _, idx = heapq.heappop(ready)
        if placed[idx]:
            continue
        placed[idx] = True
        order.append(items[idx])
        for nxt in successors[idx]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0 and not placed[nxt]:
                heapq.heappush(ready, keys[nxt])

    return order, SortStats(n, len(pairs), edges, intersecting, cycles)
