import { Timeline, type TimelineOptions } from "./timeline";
import { Tween, type NumericProps, type Playable, type TweenOptions } from "./tween";

export interface PlayOptions {
  /** Per-animation speed multiplier, stacked on the engine's `timeScale`. */
  timeScale?: number;
  /**
   * When adding a Tween: take its properties away from any running tween on
   * the same target. Without this, a "move to the click" tween started while
   * the previous one is still running would fight it frame by frame.
   */
  overwrite?: boolean;
}

interface Entry {
  readonly playable: Playable;
  time: number;
  timeScale: number;
  paused: boolean;
}

function checkScale(scale: number): number {
  if (!Number.isFinite(scale) || scale < 0) throw new RangeError(`timeScale must be a finite number >= 0, got ${scale}`);
  return scale;
}

/**
 * Owns the running animations and advances them with the game loop's `dt`.
 * The engine is the only place time accumulates; tweens and timelines are
 * stateless seeks over it. That means the engine can scale time (slow-mo,
 * hit-stop), pause one animation, or finish one instantly, all by changing
 * a number.
 */
export class TweenEngine {
  private entries: Entry[] = [];
  private globalScale = 1;

  get timeScale(): number {
    return this.globalScale;
  }

  set timeScale(scale: number) {
    this.globalScale = checkScale(scale);
  }

  get activeCount(): number {
    return this.entries.length;
  }

  /** Starts a playable at time 0. It renders on the next `update`. */
  play<P extends Playable>(playable: P, options: PlayOptions = {}): P {
    if (this.find(playable)) throw new Error("this animation is already playing");
    if (options.overwrite && playable instanceof Tween) this.killTweensOf(playable.target, playable.properties);
    this.entries.push({ playable, time: 0, timeScale: checkScale(options.timeScale ?? 1), paused: false });
    return playable;
  }

  /** Creates and plays a tween: `engine.to(sprite, { x: 100 }, { duration: 0.3 })`. */
  to<T extends object>(target: T, props: NumericProps<T>, options: TweenOptions<T> & PlayOptions): Tween<T> {
    return this.play(new Tween(target, props, options), options);
  }

  /** Creates a timeline to fill with `.to()` calls, already playing. */
  timeline(options: TimelineOptions & PlayOptions = {}): Timeline {
    return this.play(new Timeline(options), options);
  }

  /**
   * Advances every running animation by `dt` seconds and renders it. Finished
   * animations are removed after their final render, so their targets end on
   * exact end values. Animations started from callbacks during this update
   * begin on the next one.
   */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt must be a finite number >= 0, got ${dt}`);
    for (const entry of [...this.entries]) {
      // A callback earlier in this loop may have killed this entry.
      if (entry.paused || !this.entries.includes(entry)) continue;
      entry.time += dt * this.globalScale * entry.timeScale;
      entry.playable.render(entry.time);
      if (entry.time >= entry.playable.totalDuration) this.remove(entry);
    }
  }

  isPlaying(playable: Playable): boolean {
    return this.find(playable) !== undefined;
  }

  /** The animation's playhead in its own (scaled) seconds. */
  timeOf(playable: Playable): number {
    return this.require(playable).time;
  }

  pause(playable: Playable): void {
    this.require(playable).paused = true;
  }

  resume(playable: Playable): void {
    this.require(playable).paused = false;
  }

  /** Moves an animation's playhead and renders it there immediately. */
  seek(playable: Playable, time: number): void {
    if (!Number.isFinite(time) || time < 0) throw new RangeError(`seek time must be a finite number >= 0, got ${time}`);
    const entry = this.require(playable);
    entry.time = time;
    playable.render(time);
  }

  /** Jumps to the end (firing completion callbacks) and stops tracking it. */
  complete(playable: Playable): void {
    const entry = this.require(playable);
    if (!Number.isFinite(playable.totalDuration)) throw new RangeError("cannot complete an infinitely repeating animation");
    entry.time = playable.totalDuration;
    playable.render(entry.time);
    this.remove(entry);
  }

  /** Stops an animation where it is, without rendering it again. */
  kill(playable: Playable): void {
    const entry = this.find(playable);
    if (entry) this.remove(entry);
  }

  /** Stops every top-level tween driving `target` (optionally only some properties). */
  killTweensOf(target: object, properties?: readonly string[]): void {
    for (const entry of [...this.entries]) {
      const p = entry.playable;
      if (!(p instanceof Tween) || p.target !== target) continue;
      if (properties === undefined || p.release(properties) === 0) this.remove(entry);
    }
  }

  clear(): void {
    this.entries = [];
  }

  private find(playable: Playable): Entry | undefined {
    return this.entries.find((e) => e.playable === playable);
  }

  private require(playable: Playable): Entry {
    const entry = this.find(playable);
    if (!entry) throw new Error("that animation is not playing in this engine");
    return entry;
  }

  private remove(entry: Entry): void {
    this.entries = this.entries.filter((e) => e !== entry);
  }
}
