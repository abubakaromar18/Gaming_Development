import { describe, expect, it } from "vitest";
import { EventBus, EventCascadeError } from "../../src/engine";

type Events = {
  hit: { damage: number };
  died: { id: string };
  ping: number;
};

describe("EventBus", () => {
  it("delivers emitted payloads to typed listeners", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    bus.on("hit", ({ damage }) => seen.push(damage));
    bus.emit("hit", { damage: 3 });
    expect(seen).toEqual([3]);
  });

  it("unsubscribes with the returned function and supports once()", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    const off = bus.on("ping", (n) => seen.push(n));
    bus.once("ping", (n) => seen.push(n * 100));
    bus.emit("ping", 1);
    off();
    bus.emit("ping", 2);
    expect(seen).toEqual([1, 100]);
    expect(bus.listenerCount("ping")).toBe(0);
  });

  it("defers enqueued events until flush, in FIFO order", () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    bus.on("ping", (n) => seen.push(`ping ${n}`));
    bus.on("died", ({ id }) => seen.push(`died ${id}`));
    bus.enqueue("ping", 1);
    bus.enqueue("died", { id: "a" });
    bus.enqueue("ping", 2);
    expect(seen).toEqual([]);
    expect(bus.pending).toBe(3);
    expect(bus.flush()).toBe(3);
    expect(seen).toEqual(["ping 1", "died a", "ping 2"]);
  });

  it("delivers events enqueued by listeners within the same flush", () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    bus.on("hit", ({ damage }) => {
      seen.push("hit");
      if (damage > 5) bus.enqueue("died", { id: "boss" });
    });
    bus.on("died", ({ id }) => seen.push(`died ${id}`));
    bus.enqueue("hit", { damage: 9 });
    expect(bus.flush()).toBe(2);
    expect(seen).toEqual(["hit", "died boss"]);
  });

  it("detects listeners that re-enqueue forever and empties the queue", () => {
    const bus = new EventBus<Events>(4);
    bus.on("ping", (n) => bus.enqueue("ping", n + 1));
    bus.enqueue("ping", 0);
    expect(() => bus.flush()).toThrow(EventCascadeError);
    expect(bus.pending).toBe(0);
  });

  it("isolates a throwing listener and rethrows after the others ran", () => {
    const bus = new EventBus<Events>();
    const seen: number[] = [];
    bus.on("ping", () => {
      throw new Error("boom");
    });
    bus.on("ping", (n) => seen.push(n));
    expect(() => bus.emit("ping", 7)).toThrow("boom");
    expect(seen).toEqual([7]);
  });

  it("aggregates multiple listener failures during a flush", () => {
    const bus = new EventBus<Events>();
    bus.on("ping", () => {
      throw new Error("a");
    });
    bus.on("died", () => {
      throw new Error("b");
    });
    bus.enqueue("ping", 1);
    bus.enqueue("died", { id: "x" });
    expect(() => bus.flush()).toThrow(AggregateError);
    expect(bus.pending).toBe(0);
  });

  it("lets a listener unsubscribe another during dispatch without skipping it this round", () => {
    const bus = new EventBus<Events>();
    const seen: string[] = [];
    let offB = () => {};
    bus.on("ping", () => {
      seen.push("a");
      offB();
    });
    offB = bus.on("ping", () => seen.push("b"));
    bus.emit("ping", 0);
    bus.emit("ping", 0);
    expect(seen).toEqual(["a", "b", "a"]);
  });
});
