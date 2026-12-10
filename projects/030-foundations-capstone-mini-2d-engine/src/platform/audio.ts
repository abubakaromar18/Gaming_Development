/**
 * Synthesized sound effects driven purely by game events: the simulation has
 * no idea audio exists. Each cue is a short oscillator sweep, so there are no
 * audio files to ship. Browsers only allow audio after a user gesture, so the
 * context is created lazily on the first key press.
 */
import type { EventBus } from "../engine";
import type { GameEvents } from "../game/types";

interface Cue {
  readonly type: OscillatorType;
  readonly from: number;
  readonly to: number;
  readonly seconds: number;
  readonly gain: number;
}

const CUES = {
  shot: { type: "square", from: 880, to: 440, seconds: 0.07, gain: 0.05 },
  rockLarge: { type: "sawtooth", from: 120, to: 40, seconds: 0.35, gain: 0.12 },
  rockSmall: { type: "sawtooth", from: 260, to: 90, seconds: 0.18, gain: 0.09 },
  shipDown: { type: "triangle", from: 300, to: 30, seconds: 0.8, gain: 0.2 },
  wave: { type: "sine", from: 440, to: 880, seconds: 0.25, gain: 0.08 },
  extraLife: { type: "sine", from: 660, to: 1320, seconds: 0.3, gain: 0.08 },
} as const satisfies Record<string, Cue>;

export class SoundBoard {
  private audio: AudioContext | undefined;
  muted = false;

  /** Call from a user-gesture handler. */
  unlock(): void {
    if (this.audio) return;
    try {
      this.audio = new AudioContext();
    } catch {
      this.audio = undefined; // no audio support: play silently
    }
  }

  connect(events: EventBus<GameEvents>): () => void {
    const offs = [
      events.on("shotFired", () => this.play(CUES.shot)),
      events.on("rockDestroyed", ({ size }) => this.play(size === 3 ? CUES.rockLarge : CUES.rockSmall)),
      events.on("shipDestroyed", () => this.play(CUES.shipDown)),
      events.on("waveStarted", () => this.play(CUES.wave)),
      events.on("extraLife", () => this.play(CUES.extraLife)),
    ];
    return () => offs.forEach((off) => off());
  }

  private play(cue: Cue): void {
    const audio = this.audio;
    if (!audio || this.muted) return;
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = cue.type;
    osc.frequency.setValueAtTime(cue.from, t);
    osc.frequency.exponentialRampToValueAtTime(cue.to, t + cue.seconds);
    gain.gain.setValueAtTime(cue.gain, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + cue.seconds);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + cue.seconds);
  }
}
