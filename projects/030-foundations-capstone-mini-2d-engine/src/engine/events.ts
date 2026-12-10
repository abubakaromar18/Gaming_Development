/**
 * Typed publish/subscribe event bus.
 *
 * Two delivery modes:
 * - `emit` dispatches synchronously, for events that must be handled right now.
 * - `enqueue` defers delivery until `flush()`, which the engine calls once
 *   after each fixed step. Gameplay code uses this so listeners never run in
 *   the middle of a physics update (no re-entrancy, no half-updated state).
 *
 * Event names and payload shapes come from a single map type, so a typo in an
 * event name or a wrong payload field is a compile error.
 */
export type EventMap = { [type: string]: unknown };
export type Listener<T> = (payload: T) => void;

/** The narrow capability gameplay code needs: it can raise events, nothing else. */
export interface EventSink<E extends EventMap> {
  enqueue<K extends keyof E>(type: K, payload: E[K]): void;
}

/** Thrown when listeners keep re-enqueuing events and the queue never drains. */
export class EventCascadeError extends Error {
  override name = "EventCascadeError";
}

export class EventBus<E extends EventMap> implements EventSink<E> {
  private readonly listeners = new Map<keyof E, Set<Listener<unknown>>>();
  private queue: Array<{ type: keyof E; payload: unknown }> = [];

  /** @param maxFlushPasses how many rounds of "listeners enqueue more events" one flush tolerates. */
  constructor(private readonly maxFlushPasses = 16) {
    if (!Number.isInteger(maxFlushPasses) || maxFlushPasses < 1) {
      throw new RangeError("maxFlushPasses must be a positive integer");
    }
  }

  /** Subscribe; returns the matching unsubscribe function. */
  on<K extends keyof E>(type: K, listener: Listener<E[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const stored = listener as Listener<unknown>;
    set.add(stored);
    return () => {
      set.delete(stored);
    };
  }

  /** Subscribe for a single delivery. */
  once<K extends keyof E>(type: K, listener: Listener<E[K]>): () => void {
    const off = this.on(type, (payload) => {
      off();
      listener(payload);
    });
    return off;
  }

  /** Deliver immediately to current listeners. */
  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const errors = this.dispatch(type, payload);
    throwCollected(errors, String(type));
  }

  /** Queue for the next `flush()`. */
  enqueue<K extends keyof E>(type: K, payload: E[K]): void {
    this.queue.push({ type, payload });
  }

  get pending(): number {
    return this.queue.length;
  }

  /**
   * Deliver queued events in FIFO order. Events enqueued by listeners during
   * the flush are delivered in a following pass of the same flush. A listener
   * that throws does not stop the others; all errors are rethrown at the end.
   * @returns the number of events delivered.
   */
  flush(): number {
    let delivered = 0;
    const errors: unknown[] = [];
    for (let pass = 0; this.queue.length > 0; pass++) {
      if (pass >= this.maxFlushPasses) {
        const stuck = this.queue.length;
        this.queue = [];
        throw new EventCascadeError(
          `${stuck} events still queued after ${this.maxFlushPasses} passes; a listener is probably re-enqueuing in a loop`,
        );
      }
      const batch = this.queue;
      this.queue = [];
      for (const event of batch) {
        errors.push(...this.dispatch(event.type, event.payload));
        delivered++;
      }
    }
    throwCollected(errors, "flush");
    return delivered;
  }

  listenerCount<K extends keyof E>(type: K): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  private dispatch(type: keyof E, payload: unknown): unknown[] {
    const set = this.listeners.get(type);
    if (!set || set.size === 0) return [];
    const errors: unknown[] = [];
    // Snapshot so listeners may (un)subscribe while being called.
    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch (err) {
        errors.push(err);
      }
    }
    return errors;
  }
}

function throwCollected(errors: unknown[], label: string): void {
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `${errors.length} event listeners failed (${label})`);
}
