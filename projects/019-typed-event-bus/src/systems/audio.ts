/**
 * Maps events to sound cues. It holds no game state and never asks the game
 * anything: if an event fires, a sound plays. The actual synthesis sits
 * behind `SoundSink`, so this mapping is unit-tested with a fake sink and the
 * browser plugs in Web Audio (see platform/webAudioSink.ts).
 */
import { combine, type Subscriber, type Unsubscribe } from "../core/eventBus";
import type { GameEvents } from "../core/events";

export type Cue = "catch" | "golden" | "hit" | "comboUp" | "comboLost" | "wave" | "gameOver" | "highScore" | "pause";

export interface CueOptions {
  /** Playback-rate style pitch multiplier; 1 is the cue's natural pitch. */
  readonly pitch: number;
  /** Stereo position in [-1, 1]. */
  readonly pan: number;
}

export interface SoundSink {
  play(cue: Cue, options: CueOptions): void;
}

export class AudioSystem {
  private readonly unsubscribe: Unsubscribe;

  /** `fieldWidth` turns event x positions into stereo pan. */
  constructor(bus: Subscriber<GameEvents>, private readonly sink: SoundSink, private readonly fieldWidth: number) {
    if (!(fieldWidth > 0)) throw new RangeError(`fieldWidth must be positive, got ${fieldWidth}`);
    this.unsubscribe = combine(
      bus.on("starCaught", ({ x, kind }) => this.play(kind === "golden" ? "golden" : "catch", 1, x)),
      bus.on("rockHit", ({ x }) => this.play("hit", 1, x)),
      bus.on("comboChanged", ({ multiplier, previousMultiplier }) => {
        // Each new multiplier tier plays a little higher than the last.
        if (multiplier > previousMultiplier) this.play("comboUp", 1 + 0.12 * (multiplier - 2));
      }),
      bus.on("comboBroken", ({ combo }) => {
        if (combo >= 3) this.play("comboLost");
      }),
      bus.on("waveAdvanced", () => this.play("wave")),
      bus.on("gameOver", () => this.play("gameOver")),
      bus.on("highScore", () => this.play("highScore")),
      bus.on("paused", () => this.play("pause")),
      bus.on("resumed", () => this.play("pause", 1.5)),
    );
  }

  dispose(): void {
    this.unsubscribe();
  }

  private play(cue: Cue, pitch = 1, x?: number): void {
    const pan = x === undefined ? 0 : Math.max(-1, Math.min(1, (x / this.fieldWidth) * 2 - 1));
    this.sink.play(cue, { pitch, pan });
  }
}
