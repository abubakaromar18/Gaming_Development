/**
 * Records the most recent events in a fixed-size ring buffer, using the
 * bus's `onAny` wildcard. Powers the in-game debug overlay (press E) and is
 * the kind of tap you'd point at telemetry or a replay recorder.
 */
import type { EventBus, Unsubscribe } from "../core/eventBus";
import type { GameEvents } from "../core/events";

export interface LogEntry {
  /** Monotonic sequence number, starting at 1. */
  readonly seq: number;
  readonly type: keyof GameEvents;
  readonly payload: unknown;
}

export class EventLog {
  private readonly buffer: (LogEntry | undefined)[];
  private seq = 0;
  private readonly unsubscribe: Unsubscribe;

  constructor(bus: Pick<EventBus<GameEvents>, "onAny">, readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError(`capacity must be a positive integer, got ${capacity}`);
    this.buffer = new Array<LogEntry | undefined>(capacity);
    this.unsubscribe = bus.onAny((type, payload) => {
      this.seq++;
      this.buffer[this.seq % capacity] = { seq: this.seq, type, payload };
    });
  }

  /** Total events seen, including ones that have scrolled out of the buffer. */
  get total(): number {
    return this.seq;
  }

  /** Retained entries, oldest first. */
  entries(): LogEntry[] {
    const out: LogEntry[] = [];
    const first = Math.max(1, this.seq - this.capacity + 1);
    for (let s = first; s <= this.seq; s++) {
      const entry = this.buffer[s % this.capacity];
      if (entry) out.push(entry);
    }
    return out;
  }

  dispose(): void {
    this.unsubscribe();
  }
}

/** One compact line per event, e.g. `#12 starCaught x=104 y=598 kind=golden`. */
export function formatEntry(entry: LogEntry): string {
  const fields =
    entry.payload && typeof entry.payload === "object"
      ? Object.entries(entry.payload).map(([k, v]) => `${k}=${typeof v === "number" ? round(v) : String(v)}`)
      : [];
  return [`#${entry.seq}`, entry.type, ...fields].join(" ");
}

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
