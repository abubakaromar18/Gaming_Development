import { describe, expect, it } from "vitest";
import { emptyInputFrame, InputMapper } from "../../src/engine";

type A = "left" | "right" | "jump";
const bindings = { left: ["ArrowLeft", "KeyA"], right: ["ArrowRight"], jump: ["Space"] } as const;

describe("InputMapper", () => {
  it("reports a press on exactly one sample, then only held", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("Space");
    const first = input.sample();
    expect(first.pressed("jump")).toBe(true);
    expect(first.held("jump")).toBe(true);
    const second = input.sample();
    expect(second.pressed("jump")).toBe(false);
    expect(second.held("jump")).toBe(true);
    input.keyUp("Space");
    const third = input.sample();
    expect(third.released("jump")).toBe(true);
    expect(third.held("jump")).toBe(false);
  });

  it("does not lose a tap that starts and ends between two samples", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("Space");
    input.keyUp("Space");
    const frame = input.sample();
    expect(frame.pressed("jump")).toBe(true);
    expect(frame.held("jump")).toBe(true);
    expect(frame.released("jump")).toBe(true);
    expect(input.sample().held("jump")).toBe(false);
  });

  it("ignores OS key auto-repeat", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("Space");
    input.sample();
    input.keyDown("Space");
    expect(input.sample().pressed("jump")).toBe(false);
  });

  it("treats two keys bound to one action as one action", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("ArrowLeft");
    input.sample();
    input.keyDown("KeyA");
    expect(input.sample().pressed("left")).toBe(false);
    input.keyUp("ArrowLeft");
    const stillHeld = input.sample();
    expect(stillHeld.released("left")).toBe(false);
    expect(stillHeld.held("left")).toBe(true);
  });

  it("derives an axis and cancels opposing input", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("ArrowRight");
    expect(input.sample().axis("left", "right")).toBe(1);
    input.keyDown("ArrowLeft");
    expect(input.sample().axis("left", "right")).toBe(0);
    input.keyUp("ArrowRight");
    expect(input.sample().axis("left", "right")).toBe(-1);
  });

  it("releases everything on reset (focus loss)", () => {
    const input = new InputMapper<A>(bindings);
    input.keyDown("ArrowLeft");
    input.keyDown("Space");
    input.sample();
    input.reset();
    const frame = input.sample();
    expect(frame.released("left")).toBe(true);
    expect(frame.released("jump")).toBe(true);
    expect(frame.held("left")).toBe(false);
  });

  it("rebinds actions at runtime", () => {
    const input = new InputMapper<A>(bindings);
    input.rebind("jump", ["KeyK"]);
    input.keyDown("Space");
    expect(input.sample().pressed("jump")).toBe(false);
    input.keyDown("KeyK");
    expect(input.sample().pressed("jump")).toBe(true);
    expect(() => input.rebind("fly" as A, [])).toThrow(/unknown action/);
  });

  it("provides an empty frame for before the first step", () => {
    const frame = emptyInputFrame<A>();
    expect(frame.held("jump") || frame.pressed("jump") || frame.released("jump")).toBe(false);
  });
});
