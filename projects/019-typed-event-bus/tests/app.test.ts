import { describe, expect, it } from "vitest";
import { Arcade } from "../src/app";
import type { GameView } from "../src/core/game";
import type { Cue, SoundSink } from "../src/systems/audio";
import { memoryHighScoreStore } from "../src/systems/score";

/** A simple bot: chase the lowest star, steer away from a rock that's about to land. */
function autopilot(view: GameView): number {
  const target = view.objects.filter((o) => o.kind !== "rock").sort((a, b) => b.y - a.y)[0];
  const threat = view.objects.find((o) => o.kind === "rock" && o.y > 480 && Math.abs(o.x - view.basketX) < 60);
  if (threat) return threat.x > view.basketX ? -1 : 1;
  if (!target) return 0;
  const dx = target.x - view.basketX;
  return Math.abs(dx) < 6 ? 0 : Math.sign(dx);
}

function play(seed: number, options: { sink?: SoundSink; muteAt?: number } = {}) {
  const arcade = new Arcade({ store: memoryHighScoreStore(), sink: options.sink });
  const deltas: number[] = [];
  arcade.bus.on("scoreChanged", ({ delta }) => deltas.push(delta));
  arcade.start(seed);
  const dt = 1 / 120;
  for (let i = 0; i < 120 * 90 && arcade.game.view.phase === "playing"; i++) {
    if (i === options.muteAt) arcade.setAudioEnabled(false);
    arcade.tick(dt, { move: autopilot(arcade.game.view) });
  }
  return { arcade, deltas };
}

describe("Arcade (everything wired through the bus)", () => {
  it("score, HUD, and the event stream agree after a full autoplayed run", () => {
    const cues: Cue[] = [];
    const { arcade, deltas } = play(2026, { sink: { play: (cue) => cues.push(cue) } });
    const score = arcade.score.current.score;
    expect(score).toBeGreaterThan(0);
    expect(deltas.reduce((a, b) => a + b, 0)).toBe(score);
    expect(arcade.hud.snapshot().score).toBe(score);
    expect(cues.filter((c) => c === "catch" || c === "golden").length).toBe(deltas.length);
    expect(arcade.bus.pending).toBe(0);
  });

  it("removing the audio system mid-game changes nothing else", () => {
    const withAudio = play(99, { sink: { play: () => {} } });
    const muted = play(99, { sink: { play: () => {} }, muteAt: 600 });
    const silent = play(99);
    for (const run of [muted, silent]) {
      expect(run.arcade.score.current).toEqual(withAudio.arcade.score.current);
      expect(run.arcade.game.view.elapsed).toBe(withAudio.arcade.game.view.elapsed);
      expect(run.deltas).toEqual(withAudio.deltas);
    }
    expect(muted.arcade.audioEnabled).toBe(false);
  });

  it("re-enabling audio attaches exactly one audio system", () => {
    const cues: Cue[] = [];
    const arcade = new Arcade({ store: memoryHighScoreStore(), sink: { play: (c) => cues.push(c) } });
    arcade.setAudioEnabled(false);
    arcade.setAudioEnabled(true);
    arcade.setAudioEnabled(true);
    arcade.start(1);
    arcade.togglePause();
    expect(cues).toEqual(["pause"]);
    expect(arcade.hud.snapshot().paused).toBe(true);
  });

  it("restarting resets the score and HUD but keeps the best", () => {
    const { arcade } = play(5);
    const best = arcade.score.current.best;
    arcade.start(6);
    expect(arcade.score.current.score).toBe(0);
    expect(arcade.hud.snapshot()).toMatchObject({ score: 0, best, lives: 3, result: null });
  });
});
