/**
 * Scene stack with lifecycle hooks and deferred transitions.
 *
 * Scenes are pushed on top of each other: a pause menu is pushed over the
 * gameplay scene and popped to resume it, while the title → play → game-over
 * flow uses `replace`. Each scene gets `enter/exit` (created/destroyed) and
 * `pause/resume` (covered/uncovered) callbacks so it can own resources such as
 * event subscriptions.
 *
 * Transitions requested while the stack is updating, rendering, or running a
 * lifecycle hook are queued and applied afterwards, so the stack never changes
 * underneath the loop that is iterating it.
 */
import type { DrawList } from "./draw";

export interface Scene<C> {
  readonly name: string;
  /** Draw the scenes beneath this one (overlays, dialogs). */
  readonly transparent?: boolean;
  /** Keep updating the scenes beneath this one (HUD overlays that don't pause play). */
  readonly updateBelow?: boolean;
  enter?(ctx: C): void;
  exit?(ctx: C): void;
  pause?(ctx: C): void;
  resume?(ctx: C): void;
  update(ctx: C, dt: number): void;
  render(ctx: C, draw: DrawList): void;
}

type Transition<C> =
  | { readonly op: "push"; readonly scene: Scene<C> }
  | { readonly op: "pop" }
  | { readonly op: "replace"; readonly scene: Scene<C> }
  | { readonly op: "reset"; readonly scene: Scene<C> };

/** Guards against scenes that keep requesting transitions from their own hooks. */
const MAX_TRANSITIONS_PER_APPLY = 64;

export class SceneStack<C> {
  private readonly stack: Scene<C>[] = [];
  private readonly pending: Transition<C>[] = [];
  private busy = false;

  constructor(private readonly ctx: C) {}

  get top(): Scene<C> | undefined {
    return this.stack[this.stack.length - 1];
  }

  get depth(): number {
    return this.stack.length;
  }

  /** Scene names from bottom to top, for debugging and tests. */
  names(): string[] {
    return this.stack.map((s) => s.name);
  }

  /** The topmost scene with this name, if any. */
  find(name: string): Scene<C> | undefined {
    for (let i = this.stack.length - 1; i >= 0; i--) if (this.stack[i]!.name === name) return this.stack[i];
    return undefined;
  }

  push(scene: Scene<C>): void {
    this.request({ op: "push", scene });
  }

  pop(): void {
    this.request({ op: "pop" });
  }

  /** Swap the top scene; the scene beneath is neither paused nor resumed. */
  replace(scene: Scene<C>): void {
    this.request({ op: "replace", scene });
  }

  /** Exit every scene, then start fresh with `scene`. */
  reset(scene: Scene<C>): void {
    this.request({ op: "reset", scene });
  }

  update(dt: number): void {
    this.guarded(() => {
      for (const scene of this.activeSlice("updateBelow")) scene.update(this.ctx, dt);
    });
  }

  render(draw: DrawList): void {
    this.guarded(() => {
      for (const scene of this.activeSlice("transparent")) scene.render(this.ctx, draw);
    });
  }

  private request(transition: Transition<C>): void {
    this.pending.push(transition);
    if (!this.busy) this.guarded(() => {});
  }

  /** Run `body` with transitions deferred, then apply everything that queued up. */
  private guarded(body: () => void): void {
    const outer = this.busy;
    this.busy = true;
    try {
      body();
      if (!outer) this.applyPending();
    } finally {
      this.busy = outer;
    }
  }

  private applyPending(): void {
    let applied = 0;
    for (let t = this.pending.shift(); t; t = this.pending.shift()) {
      if (++applied > MAX_TRANSITIONS_PER_APPLY) {
        this.pending.length = 0;
        throw new Error("scene transitions keep re-triggering each other");
      }
      this.apply(t);
    }
  }

  private apply(t: Transition<C>): void {
    switch (t.op) {
      case "push":
        this.top?.pause?.(this.ctx);
        this.stack.push(t.scene);
        t.scene.enter?.(this.ctx);
        return;
      case "pop": {
        const leaving = this.stack.pop();
        if (!leaving) throw new Error("pop() on an empty scene stack");
        leaving.exit?.(this.ctx);
        this.top?.resume?.(this.ctx);
        return;
      }
      case "replace":
        this.stack.pop()?.exit?.(this.ctx);
        this.stack.push(t.scene);
        t.scene.enter?.(this.ctx);
        return;
      case "reset":
        while (this.stack.length > 0) this.stack.pop()!.exit?.(this.ctx);
        this.stack.push(t.scene);
        t.scene.enter?.(this.ctx);
        return;
    }
  }

  /** The top scene plus every scene beneath it reachable through `flag`. */
  private activeSlice(flag: "updateBelow" | "transparent"): Scene<C>[] {
    let start = this.stack.length - 1;
    while (start > 0 && this.stack[start]![flag]) start--;
    return this.stack.slice(Math.max(start, 0));
  }
}
