/**
 * Fixed-capacity object pool.
 *
 * Bullets and particles are created and destroyed dozens of times a second.
 * Preallocating them avoids garbage-collector pauses mid-game and puts a hard
 * cap on how many can exist. `acquire()` returns `undefined` when the pool is
 * exhausted, which forces the caller to decide what that means (skip the shot,
 * drop the particle) instead of silently allocating.
 */
export class Pool<T extends object> {
  private readonly items: T[] = [];
  private readonly active: boolean[] = [];
  private readonly free: number[] = [];
  private readonly indexOf = new Map<T, number>();

  constructor(
    readonly capacity: number,
    create: () => T,
    private readonly onRelease?: (item: T) => void,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError("pool capacity must be a positive integer");
    for (let i = 0; i < capacity; i++) {
      const item = create();
      this.items.push(item);
      this.active.push(false);
      this.indexOf.set(item, i);
    }
    // Reverse so slot 0 is handed out first; iteration order then stays stable.
    for (let i = capacity - 1; i >= 0; i--) this.free.push(i);
  }

  get activeCount(): number {
    return this.capacity - this.free.length;
  }

  acquire(): T | undefined {
    const index = this.free.pop();
    if (index === undefined) return undefined;
    this.active[index] = true;
    return this.items[index];
  }

  release(item: T): void {
    const index = this.indexOf.get(item);
    if (index === undefined) throw new Error("item does not belong to this pool");
    if (!this.active[index]) throw new Error("item released twice");
    this.active[index] = false;
    this.onRelease?.(item);
    this.free.push(index);
  }

  /** Visit active items in slot order. Releasing the visited item is safe. */
  forEachActive(visit: (item: T) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      if (this.active[i]) visit(this.items[i]!);
    }
  }

  releaseAll(): void {
    this.forEachActive((item) => this.release(item));
  }
}
