import { describe, expect, it } from "vitest";
import { DrawList, SceneStack, type Scene } from "../../src/engine";

interface Ctx {
  log: string[];
  stack?: SceneStack<Ctx>;
}

function scene(name: string, extra: Partial<Scene<Ctx>> = {}): Scene<Ctx> {
  return {
    name,
    enter: (c) => c.log.push(`${name}.enter`),
    exit: (c) => c.log.push(`${name}.exit`),
    pause: (c) => c.log.push(`${name}.pause`),
    resume: (c) => c.log.push(`${name}.resume`),
    update: (c) => c.log.push(`${name}.update`),
    render: (c, draw) => {
      c.log.push(`${name}.render`);
      draw.text(name, 0, 0);
    },
    ...extra,
  };
}

function setup() {
  const ctx: Ctx = { log: [] };
  const stack = new SceneStack(ctx);
  ctx.stack = stack;
  return { ctx, stack };
}

describe("SceneStack", () => {
  it("runs lifecycle hooks in order for push, pop, and replace", () => {
    const { ctx, stack } = setup();
    stack.push(scene("game"));
    stack.push(scene("pause"));
    stack.pop();
    stack.replace(scene("over"));
    expect(ctx.log).toEqual([
      "game.enter",
      "game.pause",
      "pause.enter",
      "pause.exit",
      "game.resume",
      "game.exit",
      "over.enter",
    ]);
    expect(stack.names()).toEqual(["over"]);
  });

  it("defers transitions requested during update until the update finishes", () => {
    const { ctx, stack } = setup();
    stack.push(
      scene("game", {
        update: (c) => {
          c.stack!.push(scene("pause"));
          c.log.push(`depth during update ${c.stack!.depth}`);
        },
      }),
    );
    ctx.log.length = 0;
    stack.update(1 / 60);
    expect(ctx.log).toEqual(["depth during update 1", "game.pause", "pause.enter"]);
    expect(stack.top?.name).toBe("pause");
  });

  it("only updates the top scene unless it opts into updating below", () => {
    const { ctx, stack } = setup();
    stack.push(scene("game"));
    stack.push(scene("menu"));
    ctx.log.length = 0;
    stack.update(0.1);
    expect(ctx.log).toEqual(["menu.update"]);

    stack.push(scene("hud", { updateBelow: true }));
    ctx.log.length = 0;
    stack.update(0.1);
    expect(ctx.log).toEqual(["menu.update", "hud.update"]);
  });

  it("renders transparent overlays over the scenes beneath, bottom first", () => {
    const { ctx, stack } = setup();
    stack.push(scene("title"));
    stack.push(scene("game"));
    stack.push(scene("pause", { transparent: true }));
    ctx.log.length = 0;
    const draw = new DrawList();
    stack.render(draw);
    expect(ctx.log).toEqual(["game.render", "pause.render"]);
    expect(draw.length).toBe(2);
  });

  it("reset exits every scene from the top down", () => {
    const { ctx, stack } = setup();
    stack.push(scene("a"));
    stack.push(scene("b"));
    ctx.log.length = 0;
    stack.reset(scene("c"));
    expect(ctx.log).toEqual(["b.exit", "a.exit", "c.enter"]);
    expect(stack.names()).toEqual(["c"]);
  });

  it("processes transitions requested from lifecycle hooks", () => {
    const { ctx, stack } = setup();
    stack.push(scene("splash", { enter: (c) => c.stack!.replace(scene("title")) }));
    expect(stack.names()).toEqual(["title"]);
    expect(ctx.log).toEqual(["splash.exit", "title.enter"]);
  });

  it("throws on pop from an empty stack and on runaway transition loops", () => {
    const { stack } = setup();
    expect(() => stack.pop()).toThrow(/empty/);
    const loop: Scene<Ctx> = scene("loop", { enter: (c) => c.stack!.replace(loop) });
    expect(() => stack.push(loop)).toThrow(/re-triggering/);
  });
});
