/**
 * A typed publish/subscribe event bus.
 *
 * The type parameter is an *event map*: an object type whose keys are event
 * names and whose values are payload types. Every method is generic over the
 * key, so `bus.on("starCaught", p => p.x)` knows `p` is a `StarCaught`
 * payload, `bus.emit("starCaught", { wrong: 1 })` is a compile error, and an
 * event whose payload is `void` is emitted with no argument at all.
 *
 * Two dispatch modes:
 *  - `emit`    delivers immediately (depth-first: a listener that emits runs
 *              the nested event's listeners before returning).
 *  - `enqueue` defers delivery until `flush()` (breadth-first, FIFO). The game
 *              loop enqueues during simulation and flushes once per tick, so
 *              no listener ever sees a half-updated world.
 */

/** Payload argument list: no argument for `void`/`undefined` payloads. */
export type PayloadArgs<P> = [P] extends [void] ? [] : [payload: P];

export type Listener<P> = (payload: P) => void;
export type Unsubscribe = () => void;

/** Called for every event, with its name. Used by loggers and debug overlays. */
export type AnyListener<E> = <K extends keyof E>(type: K, payload: E[K]) => void;

/** The narrow capabilities a producer needs. The simulation depends on this, not on the bus. */
export interface Publisher<E> {
  emit<K extends keyof E>(type: K, ...args: PayloadArgs<E[K]>): void;
  enqueue<K extends keyof E>(type: K, ...args: PayloadArgs<E[K]>): void;
}

/** The narrow capabilities a consumer needs. */
export interface Subscriber<E> {
  on<K extends keyof E>(type: K, listener: Listener<E[K]>, options?: SubscribeOptions): Unsubscribe;
  once<K extends keyof E>(type: K, listener: Listener<E[K]>, options?: SubscribeOptions): Unsubscribe;
}

export interface SubscribeOptions {
  /** Higher runs first. Equal priorities run in subscription order. Default 0. */
  priority?: number;
}

export interface EventBusOptions {
  /**
   * Receives errors thrown by listeners. When set, a failing listener never
   * stops the others. When omitted, all listeners still run, then the error
   * (or an AggregateError for several) is rethrown to the emitter.
   */
  onListenerError?: (error: unknown, type: PropertyKey) => void;
  /** Guard against feedback loops in `flush` (A enqueues B enqueues A ...). Default 10 000. */
  maxEventsPerFlush?: number;
  /** Guard against unbounded recursion through immediate `emit`. Default 64. */
  maxEmitDepth?: number;
}

interface Entry {
  readonly listener: Listener<unknown>;
  readonly priority: number;
  readonly once: boolean;
  /** Cleared on unsubscribe so an in-flight dispatch skips it. */
  active: boolean;
}

interface Queued {
  readonly type: PropertyKey;
  readonly payload: unknown;
}

export class EventBus<E extends { [K in keyof E]: unknown }> implements Publisher<E>, Subscriber<E> {
  private readonly listeners = new Map<keyof E, Entry[]>();
  private readonly anyListeners: Array<{ fn: AnyListener<E>; active: boolean }> = [];
  private queue: Queued[] = [];
  private depth = 0;
  private flushing = false;
  private readonly onListenerError: EventBusOptions["onListenerError"];
  private readonly maxEventsPerFlush: number;
  private readonly maxEmitDepth: number;

  constructor(options: EventBusOptions = {}) {
    const { maxEventsPerFlush = 10_000, maxEmitDepth = 64 } = options;
    if (!Number.isInteger(maxEventsPerFlush) || maxEventsPerFlush < 1) {
      throw new RangeError(`maxEventsPerFlush must be a positive integer, got ${maxEventsPerFlush}`);
    }
    if (!Number.isInteger(maxEmitDepth) || maxEmitDepth < 1) {
      throw new RangeError(`maxEmitDepth must be a positive integer, got ${maxEmitDepth}`);
    }
    this.onListenerError = options.onListenerError;
    this.maxEventsPerFlush = maxEventsPerFlush;
    this.maxEmitDepth = maxEmitDepth;
  }

  on<K extends keyof E>(type: K, listener: Listener<E[K]>, options: SubscribeOptions = {}): Unsubscribe {
    return this.add(type, listener, options, false);
  }

  once<K extends keyof E>(type: K, listener: Listener<E[K]>, options: SubscribeOptions = {}): Unsubscribe {
    return this.add(type, listener, options, true);
  }

  /** Observe every event. Runs after the event's own listeners. */
  onAny(listener: AnyListener<E>): Unsubscribe {
    const record = { fn: listener, active: true };
    this.anyListeners.push(record);
    return () => {
      if (!record.active) return;
      record.active = false;
      this.anyListeners.splice(this.anyListeners.indexOf(record), 1);
    };
  }

  emit<K extends keyof E>(type: K, ...args: PayloadArgs<E[K]>): void {
    this.dispatch(type, args[0] as E[K]);
  }

  enqueue<K extends keyof E>(type: K, ...args: PayloadArgs<E[K]>): void {
    this.queue.push({ type, payload: args[0] });
  }

  /**
   * Deliver queued events in FIFO order, including events enqueued by
   * listeners during this flush. Returns how many events were delivered.
   * Throws (and drops the rest of the queue) if `maxEventsPerFlush` is hit,
   * because that almost always means two systems are feeding each other.
   */
  flush(): number {
    if (this.flushing) throw new Error("flush() called re-entrantly from a listener");
    this.flushing = true;
    let delivered = 0;
    try {
      while (this.queue.length > 0) {
        if (delivered >= this.maxEventsPerFlush) {
          const next = String(this.queue[0]?.type);
          this.queue = [];
          throw new Error(`flush exceeded ${this.maxEventsPerFlush} events (next was "${next}"): likely an event feedback loop`);
        }
        const batch = this.queue;
        this.queue = [];
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i]!;
          delivered++;
          try {
            this.dispatch(item.type as keyof E, item.payload as E[keyof E]);
          } catch (error) {
            // Keep events that were still waiting so one bad listener doesn't lose the frame.
            this.queue = batch.slice(i + 1).concat(this.queue);
            throw error;
          }
        }
      }
    } finally {
      this.flushing = false;
    }
    return delivered;
  }

  /** Number of events waiting for `flush`. */
  get pending(): number {
    return this.queue.length;
  }

  listenerCount(type?: keyof E): number {
    if (type !== undefined) return this.listeners.get(type)?.length ?? 0;
    let total = 0;
    for (const list of this.listeners.values()) total += list.length;
    return total;
  }

  /** Remove every listener and drop queued events. */
  clear(): void {
    for (const list of this.listeners.values()) for (const entry of list) entry.active = false;
    for (const record of this.anyListeners) record.active = false;
    this.listeners.clear();
    this.anyListeners.length = 0;
    this.queue = [];
  }

  private add<K extends keyof E>(type: K, listener: Listener<E[K]>, options: SubscribeOptions, once: boolean): Unsubscribe {
    const priority = options.priority ?? 0;
    if (!Number.isFinite(priority)) throw new RangeError(`priority must be finite, got ${priority}`);
    const entry: Entry = { listener: listener as Listener<unknown>, priority, once, active: true };
    const list = this.listeners.get(type) ?? [];
    // Insert after every entry with priority >= ours: stable for ties.
    let index = list.length;
    while (index > 0 && list[index - 1]!.priority < priority) index--;
    list.splice(index, 0, entry);
    this.listeners.set(type, list);
    return () => this.remove(type, entry);
  }

  private remove(type: keyof E, entry: Entry): void {
    if (!entry.active) return;
    entry.active = false;
    const list = this.listeners.get(type);
    if (!list) return;
    list.splice(list.indexOf(entry), 1);
    if (list.length === 0) this.listeners.delete(type);
  }

  private dispatch<K extends keyof E>(type: K, payload: E[K]): void {
    if (this.depth >= this.maxEmitDepth) {
      throw new Error(`emit depth exceeded ${this.maxEmitDepth} while emitting "${String(type)}": recursive emit loop`);
    }
    // Snapshot so subscribing during dispatch doesn't affect this dispatch;
    // `active` flags make unsubscribing during dispatch take effect at once.
    const entries = this.listeners.get(type)?.slice() ?? [];
    const anys = this.anyListeners.slice();
    const errors: unknown[] = [];
    this.depth++;
    try {
      for (const entry of entries) {
        if (!entry.active) continue;
        if (entry.once) this.remove(type, entry);
        this.invoke(() => entry.listener(payload), type, errors);
      }
      for (const record of anys) {
        if (record.active) this.invoke(() => record.fn(type, payload), type, errors);
      }
    } finally {
      this.depth--;
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, `${errors.length} listeners failed for "${String(type)}"`);
  }

  private invoke(call: () => void, type: PropertyKey, errors: unknown[]): void {
    try {
      call();
    } catch (error) {
      if (this.onListenerError) this.onListenerError(error, type);
      else errors.push(error);
    }
  }
}

/** Combine several unsubscribe functions into one. Handy for a system's `dispose`. */
export function combine(...unsubscribes: Unsubscribe[]): Unsubscribe {
  return () => {
    for (const unsubscribe of unsubscribes) unsubscribe();
  };
}
