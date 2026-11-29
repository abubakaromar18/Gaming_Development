import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { combine, EventBus, type PayloadArgs } from "../src/core/eventBus";

type TestEvents = {
  hit: { damage: number };
  label: string;
  ping: void;
};

const bus = () => new EventBus<TestEvents>();

describe("typing", () => {
  it("infers payload types per event and rejects wrong ones at compile time", () => {
    const b = bus();
    b.on("hit", (p) => expectTypeOf(p).toEqualTypeOf<{ damage: number }>());
    b.on("label", (p) => expectTypeOf(p).toEqualTypeOf<string>());
    expectTypeOf<PayloadArgs<void>>().toEqualTypeOf<[]>();
    expectTypeOf<PayloadArgs<number>>().toEqualTypeOf<[payload: number]>();

    b.emit("ping");
    b.emit("hit", { damage: 3 });
    // These lines are checked by `npm run typecheck` (tsc includes tests/).
    // @ts-expect-error unknown event name
    b.emit("hti", { damage: 3 });
    // @ts-expect-error wrong payload shape
    b.emit("hit", { dmg: 3 });
    // @ts-expect-error payload required
    b.emit("hit");
    // @ts-expect-error void events take no payload
    b.emit("ping", 1);
    // @ts-expect-error listener parameter type must match the event
    b.on("label", (p: number) => p);
  });
});

describe("immediate emit", () => {
  it("delivers the payload to every listener in subscription order", () => {
    const b = bus();
    const calls: string[] = [];
    b.on("hit", (p) => calls.push(`a${p.damage}`));
    b.on("hit", (p) => calls.push(`b${p.damage}`));
    b.on("label", (p) => calls.push(p));
    b.emit("hit", { damage: 2 });
    expect(calls).toEqual(["a2", "b2"]);
  });

  it("orders by priority, highest first, stable for ties", () => {
    const b = bus();
    const calls: string[] = [];
    b.on("ping", () => calls.push("low"), { priority: -1 });
    b.on("ping", () => calls.push("default1"));
    b.on("ping", () => calls.push("high"), { priority: 10 });
    b.on("ping", () => calls.push("default2"));
    b.emit("ping");
    expect(calls).toEqual(["high", "default1", "default2", "low"]);
  });

  it("rejects a non-finite priority", () => {
    expect(() => bus().on("ping", () => {}, { priority: NaN })).toThrow(RangeError);
  });

  it("unsubscribe stops delivery and is idempotent", () => {
    const b = bus();
    const fn = vi.fn();
    const off = b.on("ping", fn);
    b.emit("ping");
    off();
    off();
    b.emit("ping");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(b.listenerCount("ping")).toBe(0);
  });

  it("once listeners fire a single time, even if the event is emitted from inside them", () => {
    const b = bus();
    const fn = vi.fn(() => b.emit("ping"));
    b.once("ping", fn);
    b.emit("ping");
    b.emit("ping");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("a listener removed during dispatch does not run; one added during dispatch waits for the next emit", () => {
    const b = bus();
    const calls: string[] = [];
    let offB = () => {};
    b.on("ping", () => {
      calls.push("a");
      offB();
      b.on("ping", () => calls.push("late"));
    });
    offB = b.on("ping", () => calls.push("b"));
    b.emit("ping");
    expect(calls).toEqual(["a"]);
    b.emit("ping");
    expect(calls).toEqual(["a", "a", "late"]);
  });

  it("nested emits are depth-first", () => {
    const b = bus();
    const calls: string[] = [];
    b.on("hit", () => {
      calls.push("hit:start");
      b.emit("label", "nested");
      calls.push("hit:end");
    });
    b.on("label", (s) => calls.push(s));
    b.emit("hit", { damage: 1 });
    expect(calls).toEqual(["hit:start", "nested", "hit:end"]);
  });

  it("guards against unbounded recursive emits", () => {
    const b = new EventBus<TestEvents>({ maxEmitDepth: 8 });
    b.on("ping", () => b.emit("ping"));
    expect(() => b.emit("ping")).toThrow(/emit depth exceeded 8/);
  });
});

describe("error isolation", () => {
  it("routes listener errors to onListenerError and keeps going", () => {
    const errors: Array<[unknown, PropertyKey]> = [];
    const b = new EventBus<TestEvents>({ onListenerError: (e, t) => errors.push([e, t]) });
    const after = vi.fn();
    b.on("ping", () => { throw new Error("boom"); });
    b.on("ping", after);
    expect(() => b.emit("ping")).not.toThrow();
    expect(after).toHaveBeenCalled();
    expect(errors).toHaveLength(1);
    expect(errors[0]![1]).toBe("ping");
  });

  it("without a handler, runs every listener and then rethrows", () => {
    const b = bus();
    const after = vi.fn();
    b.on("ping", () => { throw new Error("one"); });
    b.on("ping", after);
    expect(() => b.emit("ping")).toThrow("one");
    expect(after).toHaveBeenCalled();

    b.on("ping", () => { throw new Error("two"); });
    expect(() => b.emit("ping")).toThrow(AggregateError);
  });
});

describe("queued dispatch", () => {
  it("enqueue defers delivery until flush", () => {
    const b = bus();
    const fn = vi.fn();
    b.on("label", fn);
    b.enqueue("label", "x");
    expect(fn).not.toHaveBeenCalled();
    expect(b.pending).toBe(1);
    expect(b.flush()).toBe(1);
    expect(fn).toHaveBeenCalledWith("x");
    expect(b.pending).toBe(0);
  });

  it("is FIFO and breadth-first: events queued during a flush run after what was already queued", () => {
    const b = bus();
    const calls: string[] = [];
    b.on("hit", (p) => {
      calls.push(`hit${p.damage}`);
      b.enqueue("label", `from-hit${p.damage}`);
    });
    b.on("label", (s) => calls.push(s));
    b.enqueue("hit", { damage: 1 });
    b.enqueue("hit", { damage: 2 });
    expect(b.flush()).toBe(4);
    expect(calls).toEqual(["hit1", "hit2", "from-hit1", "from-hit2"]);
  });

  it("detects feedback loops and drops the queue", () => {
    const b = new EventBus<TestEvents>({ maxEventsPerFlush: 50 });
    b.on("ping", () => b.enqueue("ping"));
    b.enqueue("ping");
    expect(() => b.flush()).toThrow(/exceeded 50 events.*"ping"/);
    expect(b.pending).toBe(0);
  });

  it("keeps the rest of the queue when a listener throws", () => {
    const b = bus();
    const labels: string[] = [];
    b.on("hit", () => { throw new Error("bad"); });
    b.on("label", (s) => labels.push(s));
    b.enqueue("hit", { damage: 1 });
    b.enqueue("label", "kept");
    expect(() => b.flush()).toThrow("bad");
    expect(b.pending).toBe(1);
    b.flush();
    expect(labels).toEqual(["kept"]);
  });

  it("refuses a re-entrant flush", () => {
    const b = bus();
    b.on("ping", () => b.flush());
    b.enqueue("ping");
    expect(() => b.flush()).toThrow(/re-entrantly/);
  });

  it("validates its options", () => {
    expect(() => new EventBus({ maxEventsPerFlush: 0 })).toThrow(RangeError);
    expect(() => new EventBus({ maxEmitDepth: 1.5 })).toThrow(RangeError);
  });
});

describe("onAny, counts, clear, combine", () => {
  it("onAny sees every event with its name, after the specific listeners", () => {
    const b = bus();
    const seen: string[] = [];
    b.on("label", () => seen.push("specific"));
    const off = b.onAny((type, payload) => seen.push(`${String(type)}:${JSON.stringify(payload)}`));
    b.emit("label", "a");
    b.emit("ping");
    off();
    b.emit("label", "b");
    expect(seen).toEqual(["specific", 'label:"a"', "ping:undefined", "specific"]);
  });

  it("counts listeners and clear removes everything", () => {
    const b = bus();
    b.on("ping", () => {});
    b.on("ping", () => {});
    b.on("hit", () => {});
    expect(b.listenerCount("ping")).toBe(2);
    expect(b.listenerCount()).toBe(3);
    b.enqueue("ping");
    b.clear();
    expect(b.listenerCount()).toBe(0);
    expect(b.pending).toBe(0);
  });

  it("combine unsubscribes a whole group", () => {
    const b = bus();
    const fn = vi.fn();
    const off = combine(b.on("ping", fn), b.on("label", fn), b.onAny(fn));
    off();
    b.emit("ping");
    b.emit("label", "x");
    expect(fn).not.toHaveBeenCalled();
  });
});
