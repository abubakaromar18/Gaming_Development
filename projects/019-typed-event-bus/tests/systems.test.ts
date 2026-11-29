import { describe, expect, it } from "vitest";
import { AudioSystem, type Cue, type CueOptions, type SoundSink } from "../src/systems/audio";
import { EventLog, formatEntry } from "../src/systems/eventLog";
import { HudModel } from "../src/systems/hud";
import { memoryHighScoreStore, ScoreSystem } from "../src/systems/score";
import { recordingBus } from "./helpers";

const at = { x: 100, y: 590 };

describe("ScoreSystem", () => {
  function setup(best = 0) {
    const rec = recordingBus();
    const store = memoryHighScoreStore(best);
    const score = new ScoreSystem(rec.bus, store, { starPoints: 10, goldenPoints: 50, comboStep: 3, maxMultiplier: 3 });
    rec.bus.enqueue("gameStarted", { lives: 3 });
    rec.bus.flush();
    return { ...rec, score, store };
  }
  const catchStar = (bus: ReturnType<typeof setup>["bus"], kind: "star" | "golden" = "star") => {
    bus.enqueue("starCaught", { ...at, kind });
    bus.flush();
  };

  it("resets on gameStarted and reports the stored best", () => {
    const { events } = setup(120);
    expect(events.at(-1)).toEqual({ type: "scoreReset", payload: { best: 120 } });
  });

  it("turns catches into scoreChanged with combo multipliers that cap", () => {
    const { bus, score, events } = setup();
    for (let i = 0; i < 9; i++) catchStar(bus);
    const deltas = events.filter((e) => e.type === "scoreChanged").map((e) => (e.payload as { delta: number }).delta);
    expect(deltas).toEqual([10, 10, 20, 20, 20, 30, 30, 30, 30]);
    expect(score.current).toMatchObject({ score: 200, combo: 9, multiplier: 3 });
    expect(events.filter((e) => e.type === "comboChanged").map((e) => e.payload)).toEqual([
      { combo: 3, multiplier: 2, previousMultiplier: 1 },
      { combo: 6, multiplier: 3, previousMultiplier: 2 },
    ]);
  });

  it("golden stars are worth more, and scoreChanged carries the catch position", () => {
    const { bus, events } = setup();
    catchStar(bus, "golden");
    expect(events.at(-1)).toEqual({ type: "scoreChanged", payload: { score: 50, delta: 50, ...at } });
  });

  it("a miss or a rock hit breaks the combo; an empty combo breaks silently", () => {
    const { bus, score, types } = setup();
    for (let i = 0; i < 4; i++) catchStar(bus);
    bus.enqueue("starMissed", { x: 0 });
    bus.flush();
    expect(score.current.combo).toBe(0);
    expect(types().slice(-2)).toEqual(["comboBroken", "comboChanged"]);
    const count = types().length;
    bus.enqueue("rockHit", { ...at, livesLeft: 2 });
    bus.flush();
    expect(types().slice(count)).toEqual(["rockHit"]);
  });

  it("saves and announces a new high score on gameOver only when beaten", () => {
    const { bus, store, events } = setup(15);
    catchStar(bus);
    bus.enqueue("gameOver", { wave: 1, elapsed: 3 });
    bus.flush();
    expect(events.some((e) => e.type === "highScore")).toBe(false);
    catchStar(bus);
    bus.enqueue("gameOver", { wave: 1, elapsed: 4 });
    bus.flush();
    expect(events.at(-1)).toEqual({ type: "highScore", payload: { score: 20, previous: 15 } });
    expect(store.load()).toBe(20);
  });

  it("treats a corrupt stored value as no high score and validates config", () => {
    const rec = recordingBus();
    const s = new ScoreSystem(rec.bus, { load: () => Number.NaN, save: () => {} });
    expect(s.current.best).toBe(0);
    expect(() => new ScoreSystem(rec.bus, memoryHighScoreStore(), { starPoints: 1, goldenPoints: 1, comboStep: 0, maxMultiplier: 1 })).toThrow(RangeError);
  });

  it("dispose unsubscribes every handler", () => {
    const { bus, score } = setup();
    score.dispose();
    catchStar(bus);
    expect(score.current.score).toBe(0);
  });
});

describe("AudioSystem", () => {
  function setup() {
    const rec = recordingBus();
    const played: Array<[Cue, CueOptions]> = [];
    const sink: SoundSink = { play: (cue, options) => played.push([cue, options]) };
    const audio = new AudioSystem(rec.bus, sink, 400);
    return { bus: rec.bus, played, audio };
  }

  it("maps gameplay events to cues, panned by position", () => {
    const { bus, played } = setup();
    bus.emit("starCaught", { x: 0, y: 0, kind: "star" });
    bus.emit("starCaught", { x: 400, y: 0, kind: "golden" });
    bus.emit("rockHit", { x: 200, y: 0, livesLeft: 1 });
    bus.emit("waveAdvanced", { wave: 2 });
    bus.emit("gameOver", { wave: 2, elapsed: 30 });
    bus.emit("highScore", { score: 10, previous: 0 });
    expect(played).toEqual([
      ["catch", { pitch: 1, pan: -1 }],
      ["golden", { pitch: 1, pan: 1 }],
      ["hit", { pitch: 1, pan: 0 }],
      ["wave", { pitch: 1, pan: 0 }],
      ["gameOver", { pitch: 1, pan: 0 }],
      ["highScore", { pitch: 1, pan: 0 }],
    ]);
  });

  it("plays rising combo cues only on the way up, and only notable combo losses", () => {
    const { bus, played } = setup();
    bus.emit("comboChanged", { combo: 5, multiplier: 2, previousMultiplier: 1 });
    bus.emit("comboChanged", { combo: 10, multiplier: 3, previousMultiplier: 2 });
    bus.emit("comboChanged", { combo: 0, multiplier: 1, previousMultiplier: 3 });
    bus.emit("comboBroken", { combo: 2 });
    bus.emit("comboBroken", { combo: 7 });
    expect(played.map(([cue, o]) => `${cue}@${o.pitch.toFixed(2)}`)).toEqual(["comboUp@1.00", "comboUp@1.12", "comboLost@1.00"]);
  });

  it("goes silent after dispose", () => {
    const { bus, played, audio } = setup();
    audio.dispose();
    bus.emit("paused");
    expect(played).toHaveLength(0);
    expect(bus.listenerCount()).toBe(0);
  });
});

describe("HudModel", () => {
  function setup() {
    const rec = recordingBus();
    const hud = new HudModel(rec.bus, { width: 480, height: 640 }, { popupSeconds: 1, flashSeconds: 0.5, bannerSeconds: 2, maxPopups: 3 });
    rec.bus.emit("gameStarted", { lives: 3 });
    rec.bus.emit("scoreReset", { best: 40 });
    return { bus: rec.bus, hud };
  }

  it("mirrors score, lives, wave, and multiplier from events", () => {
    const { bus, hud } = setup();
    bus.emit("scoreChanged", { score: 60, delta: 60, ...at });
    bus.emit("comboChanged", { combo: 5, multiplier: 2, previousMultiplier: 1 });
    bus.emit("rockHit", { ...at, livesLeft: 2 });
    bus.emit("waveAdvanced", { wave: 4 });
    expect(hud.snapshot()).toMatchObject({ score: 60, best: 60, lives: 2, wave: 4, multiplier: 2, banner: "WAVE 4", flash: 1 });
  });

  it("ages popups, the flash, and the banner, and bounds the popup list", () => {
    const { bus, hud } = setup();
    for (let i = 1; i <= 5; i++) bus.emit("scoreChanged", { score: i * 10, delta: 10, ...at });
    expect(hud.snapshot().popups).toHaveLength(3);
    bus.emit("rockHit", { ...at, livesLeft: 2 }); // pushes "ouch", dropping the oldest
    hud.update(0.25);
    const snap = hud.snapshot();
    expect(snap.flash).toBeCloseTo(0.5);
    expect(snap.popups.map((p) => p.text)).toEqual(["+10", "+10", "ouch"]);
    expect(snap.popups[0]!.progress).toBeCloseTo(0.25);
    hud.update(2);
    expect(hud.snapshot()).toMatchObject({ flash: 0, banner: null, popups: [] });
    expect(() => hud.update(-1)).toThrow(RangeError);
  });

  it("shows the result on gameOver and marks a new best when highScore follows", () => {
    const { bus, hud } = setup();
    bus.emit("scoreChanged", { score: 90, delta: 90, ...at });
    bus.emit("gameOver", { wave: 3, elapsed: 50 });
    expect(hud.snapshot().result).toEqual({ score: 90, wave: 3, newBest: false });
    bus.emit("highScore", { score: 90, previous: 40 });
    expect(hud.snapshot().result).toEqual({ score: 90, wave: 3, newBest: true });
    bus.emit("gameStarted", { lives: 3 });
    expect(hud.snapshot().result).toBeNull();
  });

  it("tracks pause state", () => {
    const { bus, hud } = setup();
    bus.emit("paused");
    expect(hud.snapshot().paused).toBe(true);
    bus.emit("resumed");
    expect(hud.snapshot().paused).toBe(false);
  });
});

describe("EventLog", () => {
  it("keeps the last N events in order via onAny", () => {
    const { bus } = recordingBus();
    const log = new EventLog(bus, 3);
    for (let w = 2; w <= 6; w++) bus.emit("waveAdvanced", { wave: w });
    expect(log.total).toBe(5);
    expect(log.entries().map((e) => [e.seq, e.payload])).toEqual([[3, { wave: 4 }], [4, { wave: 5 }], [5, { wave: 6 }]]);
    log.dispose();
    bus.emit("paused");
    expect(log.total).toBe(5);
    expect(() => new EventLog(bus, 0)).toThrow(RangeError);
  });

  it("formats entries compactly", () => {
    expect(formatEntry({ seq: 12, type: "starCaught", payload: { x: 104.26, y: 598, kind: "golden" } })).toBe("#12 starCaught x=104.3 y=598 kind=golden");
    expect(formatEntry({ seq: 1, type: "paused", payload: undefined })).toBe("#1 paused");
  });
});
