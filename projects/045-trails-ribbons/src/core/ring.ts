/**
 * Fixed-capacity FIFO ring buffer. Trails push a sample every tick and drop
 * the oldest ones as they expire, so a ring keeps both ends O(1) and never
 * reallocates after construction (an Array with shift() would copy on every
 * expiry and churn the garbage collector).
 */
export class RingBuffer<T> {
  private readonly slots: (T | undefined)[];
  private head = 0; // index of the oldest item
  private count = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`RingBuffer capacity must be a positive integer, got ${capacity}`);
    }
    this.slots = new Array<T | undefined>(capacity);
  }

  get length(): number {
    return this.count;
  }

  /** Append `item`. When full, the oldest item is evicted and returned. */
  push(item: T): T | undefined {
    if (this.count < this.capacity) {
      this.slots[this.index(this.count)] = item;
      this.count++;
      return undefined;
    }
    const evicted = this.slots[this.head];
    this.slots[this.head] = item;
    this.head = (this.head + 1) % this.capacity;
    return evicted;
  }

  /** Remove and return the oldest item. */
  shift(): T | undefined {
    if (this.count === 0) return undefined;
    const item = this.slots[this.head];
    this.slots[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this.count--;
    return item;
  }

  /** Item `i` counted from the oldest (0). Negative indices count from the newest (-1). */
  at(i: number): T | undefined {
    const k = i < 0 ? this.count + i : i;
    if (!Number.isInteger(k) || k < 0 || k >= this.count) return undefined;
    return this.slots[this.index(k)];
  }

  /** Overwrite the newest item in place. */
  replaceLast(item: T): void {
    if (this.count === 0) throw new RangeError("replaceLast on an empty RingBuffer");
    this.slots[this.index(this.count - 1)] = item;
  }

  clear(): void {
    this.slots.fill(undefined);
    this.head = 0;
    this.count = 0;
  }

  /** Oldest to newest. */
  *[Symbol.iterator](): IterableIterator<T> {
    for (let k = 0; k < this.count; k++) yield this.slots[this.index(k)] as T;
  }

  private index(k: number): number {
    return (this.head + k) % this.capacity;
  }
}
