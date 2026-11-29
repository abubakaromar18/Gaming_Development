/**
 * Procedural sound effects with the Web Audio API: every cue is a short
 * oscillator recipe, so there are no audio files at all. Browsers only allow
 * audio after a user gesture, so the context is created lazily by `unlock()`.
 */
import type { Cue, CueOptions, SoundSink } from "../systems/audio";

interface Note {
  /** Start frequency in Hz (before pitch scaling). */
  readonly from: number;
  /** End frequency in Hz; the note glides from `from` to `to`. */
  readonly to: number;
  readonly duration: number;
  readonly delay: number;
  readonly wave: OscillatorType;
  readonly gain: number;
}

const note = (from: number, to: number, duration: number, delay = 0, wave: OscillatorType = "square", gain = 0.12): Note => ({
  from, to, duration, delay, wave, gain,
});

const RECIPES: Record<Cue, readonly Note[]> = {
  catch: [note(880, 1320, 0.08, 0, "triangle", 0.18)],
  golden: [note(988, 988, 0.07, 0, "triangle", 0.16), note(1319, 1319, 0.07, 0.06, "triangle", 0.16), note(1976, 1976, 0.12, 0.12, "triangle", 0.14)],
  hit: [note(180, 50, 0.3, 0, "sawtooth", 0.2)],
  comboUp: [note(523, 523, 0.07), note(659, 659, 0.07, 0.07), note(784, 1046, 0.14, 0.14)],
  comboLost: [note(400, 180, 0.25, 0, "triangle", 0.12)],
  wave: [note(330, 660, 0.25, 0, "sine", 0.18), note(495, 990, 0.25, 0.1, "sine", 0.1)],
  gameOver: [note(392, 392, 0.2), note(330, 330, 0.2, 0.2), note(262, 131, 0.5, 0.4)],
  highScore: [note(523, 523, 0.1), note(659, 659, 0.1, 0.1), note(784, 784, 0.1, 0.2), note(1046, 1046, 0.35, 0.3)],
  pause: [note(600, 600, 0.05, 0, "sine", 0.1)],
};

export class WebAudioSink implements SoundSink {
  private context: AudioContext | null = null;

  /** Call from a key or pointer handler. Safe to call repeatedly. */
  unlock(): void {
    if (!this.context && typeof AudioContext !== "undefined") this.context = new AudioContext();
    if (this.context?.state === "suspended") void this.context.resume();
  }

  play(cue: Cue, { pitch, pan }: CueOptions): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== "running") return;
    const start = ctx.currentTime;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(ctx.destination);
    for (const n of RECIPES[cue]) {
      const t0 = start + n.delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = n.wave;
      osc.frequency.setValueAtTime(n.from * pitch, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, n.to * pitch), t0 + n.duration);
      // Fast attack, exponential decay: a click-free "blip".
      amp.gain.setValueAtTime(0.0001, t0);
      amp.gain.exponentialRampToValueAtTime(n.gain, t0 + 0.005);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + n.duration);
      osc.connect(amp).connect(panner);
      osc.start(t0);
      osc.stop(t0 + n.duration + 0.02);
    }
  }
}
