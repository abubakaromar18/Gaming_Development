/** A binary min-heap: the open set for A* and Dijkstra. */
export class MinHeap<T> {
  readonly #items: { value: T; priority: number; order: number }[] = [];
  #inserted = 0;

  get size(): number {
    return this.#items.length;
  }

  /**
   * Equal priorities pop in insertion order. That makes searches deterministic,
   * so a path never flips between two equally short routes from run to run.
   */
  push(value: T, priority: number): void {
    if (Number.isNaN(priority)) throw new RangeError("heap priority must not be NaN");
    const items = this.#items;
    items.push({ value, priority, order: this.#inserted++ });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#less(i, parent)) break;
      this.#swap(i, parent);
      i = parent;
    }
  }

  pop(): T | undefined {
    const items = this.#items;
    if (items.length === 0) return undefined;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let best = i;
        if (l < items.length && this.#less(l, best)) best = l;
        if (r < items.length && this.#less(r, best)) best = r;
        if (best === i) break;
        this.#swap(i, best);
        i = best;
      }
    }
    return top.value;
  }

  #less(a: number, b: number): boolean {
    const x = this.#items[a]!;
    const y = this.#items[b]!;
    return x.priority < y.priority || (x.priority === y.priority && x.order < y.order);
  }

  #swap(a: number, b: number): void {
    const items = this.#items;
    [items[a], items[b]] = [items[b]!, items[a]!];
  }
}
