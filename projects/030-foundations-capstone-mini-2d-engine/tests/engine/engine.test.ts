import { describe, expect, it } from "vitest";
import { Engine, type EngineContext, type Scene } from "../../src/engine";

type E = { tick: number; spawned: string };
type A = "go";
type Ctx = EngineContext<E, A>;

function makeEngine() {
  return new Engine<E, A>({ bindings: { go: ["KeyG"] }, seed: 1, width: 320, height: 200, hz: 60 });
}

describe("Engine", () => {
  it("runs the step pipeline: hooks, input sample, scene update, event flush", () => {
    const engine = makeEngine();
    const log: string[] = [];
    engine.events.on("tick", (n) => log.push(`event ${n}`));
    const scene: Scene<Ctx> = {
      name: "probe",
      update: (ctx) => {
        log.push(`update step=${ctx.time.step} go=${ctx.input.pressed("go")}`);
        ctx.events.enqueue("tick", ctx.time.step);
      },
      render: () => {},
    };
    engine.scenes.push(scene);
    engine.onBeforeStep((step) => {
      log.push(`hook ${step}`);
      if (step === 1) engine.input.keyDown("KeyG");
    });
    engine.frame(2 / 60);
    expect(log).toEqual(["hook 0", "update step=0 go=false", "event 0", "hook 1", "update step=1 go=true", "event 1"]);
    expect(engine.ctx.time.step).toBe(2);
    expect(engine.ctx.time.elapsed).toBeCloseTo(2 / 60);
  });

  it("exposes the interpolation alpha to scenes during render", () => {
    const engine = makeEngine();
    let seenAlpha = -1;
    engine.scenes.push({
      name: "r",
      update: () => {},
      render: (ctx, draw) => {
        seenAlpha = ctx.time.alpha;
        draw.circle(0, 0, 1, { color: "#fff" });
      },
    });
    engine.frame(1.25 / 60);
    const list = engine.render();
    expect(seenAlpha).toBeCloseTo(0.25);
    expect(list.length).toBe(1);
    expect(engine.render().length).toBe(1); // list is reset between renders
  });

  it("lets listeners change scenes after the update completes", () => {
    const engine = makeEngine();
    const next: Scene<Ctx> = { name: "next", update: () => {}, render: () => {} };
    engine.events.on("spawned", () => engine.scenes.replace(next));
    engine.scenes.push({ name: "first", update: (ctx) => ctx.events.enqueue("spawned", "x"), render: () => {} });
    engine.frame(1 / 60);
    expect(engine.scenes.names()).toEqual(["next"]);
  });

  it("removes before-step hooks and validates its size", () => {
    const engine = makeEngine();
    let calls = 0;
    const off = engine.onBeforeStep(() => calls++);
    engine.frame(1 / 60);
    off();
    engine.frame(1 / 60);
    expect(calls).toBe(1);
    expect(() => new Engine<E, A>({ bindings: { go: [] }, seed: 1, width: 0, height: 10 })).toThrow(RangeError);
  });
});
