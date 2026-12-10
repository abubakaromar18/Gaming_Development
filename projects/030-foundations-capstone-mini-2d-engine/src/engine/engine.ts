/**
 * The engine composes the subsystems into one fixed-step pipeline:
 *
 *   frame(seconds) ─► loop ─► for each step:
 *                               0. before-step hooks     (replays/bots inject input here)
 *                               1. input.sample()        (edges for this step)
 *                               2. scenes.update(dt)     (game logic; queues events)
 *                               3. events.flush()        (listeners react; may change scenes)
 *   render()       ─► scenes.render(drawList)            (with ctx.time.alpha for interpolation)
 *
 * It owns no platform code. A browser shell feeds it key codes and frame times
 * and hands the resulting draw list to a renderer; a test or a headless tool
 * can do exactly the same with scripted input.
 */
import { AssetManager } from "./assets";
import { DrawList } from "./draw";
import { EventBus, type EventMap } from "./events";
import { emptyInputFrame, InputMapper, type Bindings, type InputFrame } from "./input";
import { FixedTimestepLoop, type FrameResult } from "./loop";
import { mulberry32, type Rng } from "./rng";
import { SceneStack } from "./scenes";

export interface EngineOptions<A extends string> {
  readonly bindings: Bindings<A>;
  readonly seed: number;
  readonly hz?: number;
  readonly maxFrameSeconds?: number;
  /** Logical canvas size that scenes lay themselves out in. */
  readonly width: number;
  readonly height: number;
}

export interface EngineTime {
  /** Fixed steps simulated so far. */
  readonly step: number;
  /** Simulated seconds so far (step × dt). */
  readonly elapsed: number;
  /** Render interpolation factor in [0, 1), valid during `render()`. */
  readonly alpha: number;
}

/** Everything a scene may use. Passed to every scene callback. */
export interface EngineContext<E extends EventMap, A extends string> {
  readonly events: EventBus<E>;
  readonly assets: AssetManager;
  readonly scenes: SceneStack<EngineContext<E, A>>;
  readonly rng: Rng;
  readonly input: InputFrame<A>;
  readonly time: EngineTime;
  readonly width: number;
  readonly height: number;
}

type MutableContext<E extends EventMap, A extends string> = {
  -readonly [K in keyof EngineContext<E, A>]: EngineContext<E, A>[K];
} & { time: { step: number; elapsed: number; alpha: number } };

export class Engine<E extends EventMap, A extends string> {
  readonly events = new EventBus<E>();
  readonly assets = new AssetManager();
  readonly input: InputMapper<A>;
  readonly scenes: SceneStack<EngineContext<E, A>>;
  readonly ctx: EngineContext<E, A>;

  private readonly state: MutableContext<E, A>;
  private readonly loop: FixedTimestepLoop;
  private readonly drawList = new DrawList();
  private lastAlpha = 0;
  private readonly beforeStepHooks = new Set<(step: number) => void>();

  constructor(options: EngineOptions<A>) {
    if (!(options.width > 0 && options.height > 0)) throw new RangeError("width and height must be positive");
    this.input = new InputMapper(options.bindings);
    this.state = {
      events: this.events,
      assets: this.assets,
      rng: mulberry32(options.seed),
      input: emptyInputFrame<A>(),
      time: { step: 0, elapsed: 0, alpha: 0 },
      width: options.width,
      height: options.height,
      // Assigned just below; the stack needs the context and vice versa.
      scenes: undefined as unknown as SceneStack<EngineContext<E, A>>,
    };
    this.ctx = this.state;
    this.scenes = new SceneStack<EngineContext<E, A>>(this.ctx);
    this.state.scenes = this.scenes;
    this.loop = new FixedTimestepLoop(
      { hz: options.hz ?? 60, ...(options.maxFrameSeconds !== undefined && { maxFrameSeconds: options.maxFrameSeconds }) },
      (dt) => this.step(dt),
    );
  }

  get stepSeconds(): number {
    return this.loop.stepSeconds;
  }

  /** Advance by real elapsed time; runs zero or more fixed steps. */
  frame(seconds: number): FrameResult {
    const result = this.loop.advance(seconds);
    this.lastAlpha = result.alpha;
    return result;
  }

  /**
   * Run `hook` at the start of every fixed step, before input is sampled.
   * Input injected here lands on an exact step no matter how real frame time
   * is sliced, which is what replays, bots, and deterministic tests need.
   */
  onBeforeStep(hook: (step: number) => void): () => void {
    this.beforeStepHooks.add(hook);
    return () => {
      this.beforeStepHooks.delete(hook);
    };
  }

  /** Build this frame's draw list from the visible scenes. */
  render(): DrawList {
    this.drawList.reset();
    this.state.time.alpha = this.lastAlpha;
    this.scenes.render(this.drawList);
    return this.drawList;
  }

  private step(dt: number): void {
    for (const hook of this.beforeStepHooks) hook(this.state.time.step);
    this.state.input = this.input.sample();
    this.scenes.update(dt);
    this.events.flush();
    this.state.time.step++;
    this.state.time.elapsed += dt;
  }
}
