import { normalizeTiming, sampleTiming, totalDuration, type TimingOptions } from "./timing";
import { Tween, type NumericProps, type Playable, type TweenOptions } from "./tween";

/**
 * Where to place a child on a timeline, GSAP-style:
 *
 *   undefined  → at the current end (sequence it after everything)
 *   1.5        → at absolute time 1.5 s
 *   "+=0.2"    → 0.2 s after the current end ("-=0.2" overlaps by 0.2 s)
 *   "<"        → at the start of the previously added child (run in parallel)
 *   ">"        → at the end of the previously added child
 *   "<+=0.1"   → 0.1 s after the previous child's start (a hand-made stagger)
 *   "intro"    → at the label "intro"; "intro+=0.5" is half a second after it
 */
export type Position = number | string;

export interface TimelineOptions extends Omit<TimingOptions, "duration"> {
  onComplete?: () => void;
}

interface Child {
  readonly playable: Playable;
  readonly start: number;
  readonly end: number;
  /** Insertion order, so children that start together render in the order added. */
  readonly order: number;
}

const POSITION = /^(<|>|[A-Za-z_][\w-]*)?(?:([+-])=(\d*\.?\d+))?$/;

/** A zero-length child that fires a function when the playhead passes it going forward. */
class CallbackEvent implements Playable {
  readonly totalDuration = 0;
  private fired = false;
  constructor(private readonly fn: () => void) {}

  render(time: number): void {
    if (time >= 0 && !this.fired) this.fn();
    this.fired = time >= 0;
  }
}

/**
 * A container that places playables at offsets and plays them as one unit.
 * A timeline is itself a Playable, so timelines nest, and it gets delay,
 * repeat, and yoyo from the same timing math as a single tween.
 */
export class Timeline implements Playable {
  private readonly children: Child[] = [];
  private readonly labels = new Map<string, number>();
  private readonly options: TimelineOptions;
  private last: Child | null = null;
  private contentDuration = 0;
  private wasFinished = false;

  constructor(options: TimelineOptions = {}) {
    // Validate the timing options now; the duration is filled in as children arrive.
    normalizeTiming({ ...options, duration: 1 });
    this.options = options;
  }

  /** Length of one pass: the end of the latest-ending child. */
  get duration(): number {
    return this.contentDuration;
  }

  get totalDuration(): number {
    return totalDuration(this.timing());
  }

  /** Places any playable (a tween, a nested timeline, your own type). */
  add(playable: Playable, position?: Position): this {
    const length = playable.totalDuration;
    if (!Number.isFinite(length)) {
      throw new RangeError("an infinitely repeating child would make the timeline endless; repeat the timeline instead");
    }
    const start = this.resolve(position);
    const child: Child = { playable, start, end: start + length, order: this.children.length };
    this.children.push(child);
    // Stable sort by start time; insertion order breaks ties.
    this.children.sort((a, b) => a.start - b.start || a.order - b.order);
    this.contentDuration = Math.max(this.contentDuration, child.end);
    this.last = child;
    return this;
  }

  /** Shorthand for `add(new Tween(...))`, so timelines read as a chain. */
  to<T extends object>(target: T, props: NumericProps<T>, options: TweenOptions<T>, position?: Position): this {
    return this.add(new Tween(target, props, options), position);
  }

  /** Runs `fn` when the playhead reaches `position` moving forward. */
  call(fn: () => void, position?: Position): this {
    return this.add(new CallbackEvent(fn), position);
  }

  /** Names a point in time for later `Position`s. */
  label(name: string, position?: Position): this {
    if (!/^[A-Za-z_][\w-]*$/.test(name)) throw new RangeError(`invalid label name "${name}"`);
    this.labels.set(name, this.resolve(position));
    return this;
  }

  labelTime(name: string): number {
    const time = this.labels.get(name);
    if (time === undefined) throw new RangeError(`unknown label "${name}"`);
    return time;
  }

  /**
   * Seeks every child to `time`. Order matters when two children drive the
   * same property, so the rule is:
   *
   * 1. Children that haven't started yet are rewound first, latest first, so
   *    the earliest of them leaves its starting pose.
   * 2. Then children that have started render in start order, so later
   *    children win.
   *
   * With that order, `a: x 0→100` followed by `b: x 100→0` shows the right x
   * at every time, scrubbing in either direction.
   */
  render(time: number): void {
    const sample = sampleTiming(this.timing(), time);
    const local = sample.progress * this.contentDuration;
    const children = this.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]!;
      // Before the timeline's own delay, every child is rewound.
      if (!sample.started) child.playable.render(-Infinity);
      else if (local < child.start) child.playable.render(local - child.start);
    }
    if (sample.started) {
      for (const child of children) {
        if (local >= child.start) child.playable.render(local - child.start);
      }
    }
    if (sample.finished && !this.wasFinished) this.options.onComplete?.();
    this.wasFinished = sample.finished;
  }

  private timing() {
    return normalizeTiming({ ...this.options, duration: this.contentDuration });
  }

  private resolve(position: Position | undefined): number {
    if (position === undefined) return this.contentDuration;
    if (typeof position === "number") {
      if (!Number.isFinite(position) || position < 0) throw new RangeError(`position must be >= 0, got ${position}`);
      return position;
    }
    const match = POSITION.exec(position);
    if (!match || (match[1] === undefined && match[2] === undefined)) {
      throw new RangeError(`cannot parse position "${position}"`);
    }
    const [, anchor, sign, amount] = match;
    let base: number;
    if (anchor === undefined) base = this.contentDuration;
    else if (anchor === "<") base = this.last?.start ?? 0;
    else if (anchor === ">") base = this.last?.end ?? 0;
    else base = this.labelTime(anchor);
    const offset = sign === undefined ? 0 : (sign === "-" ? -1 : 1) * Number(amount);
    const resolved = base + offset;
    if (resolved < 0) throw new RangeError(`position "${position}" resolves to ${resolved}, before the timeline starts`);
    return resolved;
  }
}
