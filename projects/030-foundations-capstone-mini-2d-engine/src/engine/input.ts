/**
 * Action-mapped input with per-step edge detection.
 *
 * The platform layer forwards raw key codes (`keyDown("KeyW")`); game code only
 * ever asks about *actions* (`pressed("fire")`). Once per fixed step the engine
 * calls `sample()`, which returns an immutable `InputFrame` and consumes the
 * pressed/released edges accumulated since the previous sample.
 *
 * Two classic bugs this design avoids:
 * - A tap shorter than one simulation step (key down and up between samples)
 *   is not lost: the frame reports it as pressed, held, and released.
 * - When several steps run in one render frame, a press is reported by exactly
 *   one of them, so "toggle pause" cannot fire twice.
 */
export type Bindings<A extends string> = { readonly [K in A]: readonly string[] };

export interface InputFrame<A extends string> {
  held(action: A): boolean;
  pressed(action: A): boolean;
  released(action: A): boolean;
  /** -1, 0, or 1 from a pair of opposing actions; both held cancels out. */
  axis(negative: A, positive: A): -1 | 0 | 1;
}

class SnapshotFrame<A extends string> implements InputFrame<A> {
  constructor(
    private readonly heldSet: ReadonlySet<A>,
    private readonly pressedSet: ReadonlySet<A>,
    private readonly releasedSet: ReadonlySet<A>,
  ) {}
  held(action: A): boolean {
    return this.heldSet.has(action);
  }
  pressed(action: A): boolean {
    return this.pressedSet.has(action);
  }
  released(action: A): boolean {
    return this.releasedSet.has(action);
  }
  axis(negative: A, positive: A): -1 | 0 | 1 {
    const n = this.held(negative);
    const p = this.held(positive);
    return n === p ? 0 : n ? -1 : 1;
  }
}

/** A frame with no input, used before the first step and by headless tools. */
export function emptyInputFrame<A extends string>(): InputFrame<A> {
  return new SnapshotFrame<A>(new Set(), new Set(), new Set());
}

export class InputMapper<A extends string> {
  private readonly down = new Set<string>();
  private readonly bindings = new Map<A, readonly string[]>();
  private readonly codeIndex = new Map<string, A[]>();
  private readonly pressedSince = new Set<A>();
  private readonly releasedSince = new Set<A>();

  constructor(bindings: Bindings<A>) {
    for (const action of Object.keys(bindings) as A[]) {
      this.bindings.set(action, [...bindings[action]]);
    }
    this.rebuildIndex();
  }

  get actions(): readonly A[] {
    return [...this.bindings.keys()];
  }

  codesFor(action: A): readonly string[] {
    return this.bindings.get(action) ?? [];
  }

  /** Replace the keys bound to an action (e.g. from a settings menu). */
  rebind(action: A, codes: readonly string[]): void {
    if (!this.bindings.has(action)) throw new Error(`unknown action "${action}"`);
    const wasHeld = this.isHeld(action);
    this.bindings.set(action, [...codes]);
    this.rebuildIndex();
    if (wasHeld && !this.isHeld(action)) this.releasedSince.add(action);
  }

  keyDown(code: string): void {
    if (this.down.has(code)) return; // OS key auto-repeat
    const actions = this.codeIndex.get(code) ?? [];
    const before = actions.map((a) => this.isHeld(a));
    this.down.add(code);
    actions.forEach((a, i) => {
      if (!before[i]) this.pressedSince.add(a);
    });
  }

  keyUp(code: string): void {
    if (!this.down.has(code)) return;
    this.down.delete(code);
    for (const a of this.codeIndex.get(code) ?? []) {
      if (!this.isHeld(a)) this.releasedSince.add(a);
    }
  }

  /** Release everything, e.g. when the window loses focus and key-ups would be missed. */
  reset(): void {
    const held = this.actions.filter((a) => this.isHeld(a));
    this.down.clear();
    for (const a of held) this.releasedSince.add(a);
  }

  /** Snapshot for one simulation step; consumes accumulated edges. */
  sample(): InputFrame<A> {
    const held = new Set<A>(this.pressedSince);
    for (const a of this.bindings.keys()) if (this.isHeld(a)) held.add(a);
    const frame = new SnapshotFrame(held, new Set(this.pressedSince), new Set(this.releasedSince));
    this.pressedSince.clear();
    this.releasedSince.clear();
    return frame;
  }

  private isHeld(action: A): boolean {
    return this.codesFor(action).some((code) => this.down.has(code));
  }

  private rebuildIndex(): void {
    this.codeIndex.clear();
    for (const [action, codes] of this.bindings) {
      for (const code of codes) {
        const list = this.codeIndex.get(code) ?? [];
        list.push(action);
        this.codeIndex.set(code, list);
      }
    }
  }
}
