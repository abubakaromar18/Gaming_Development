import { describe, expect, it } from "vitest";
import { boneTip, Channel, loadRig, mulberry32, POSE_STRIDE, type Rig } from "../src/core";
import { Hero, type HeroIntent } from "../src/game/hero";
import { PoseEditor } from "../src/game/poseEditor";
import { World } from "../src/game/world";
import { pipSource, RUN_SPEED } from "../src/rigs/pip";
import snapvine from "../src/rigs/snapvine.json";

const DT = 1 / 120;
const pip: Rig = loadRig(pipSource);
const vine: Rig = loadRig(snapvine);
const intent = (partial: Partial<HeroIntent> = {}): HeroIntent => ({ move: 0, run: false, jump: false, wave: false, ...partial });

function run(hero: Hero, seconds: number, held: Partial<HeroIntent> = {}) {
  return Array.from({ length: Math.round(seconds / DT) }, () => hero.step(intent(held), DT)).flat();
}

const headHeight = (hero: Hero) => boneTip(hero.animator.skeleton, hero.animator.world, pip.skeleton.indexOf("head")).y;

describe("hero", () => {
  it("leaves alternating footsteps while walking", () => {
    const hero = new Hero(pip);
    run(hero, 0.5, { move: 1 });
    const feet = run(hero, 4, { move: 1 }).map((e) => pip.skeleton.bones[e.bone!]!.name);
    expect(feet).toHaveLength(8);
    feet.forEach((foot, i) => i > 0 && expect(foot).not.toBe(feet[i - 1]));
  });

  it("jumps, flips once, falls, lands, and stands again", () => {
    const hero = new Hero(pip);
    const states = [hero.state];
    for (let i = 0; i < 300; i++) {
      hero.step(intent({ jump: i === 5 || i === 30 || i === 40 }), DT);
      if (states.at(-1) !== hero.state) states.push(hero.state);
    }
    expect(states).toEqual(["grounded", "rising", "flipping", "falling", "landing", "grounded"]);
    expect(hero.y).toBe(0);
  });

  it("is upside down halfway through the flip", () => {
    const hero = new Hero(pip);
    hero.step(intent({ jump: true }), DT);
    run(hero, 0.25);
    hero.step(intent({ jump: true }), DT);
    let lowest = Infinity;
    for (let i = 0; i < 50; i++) {
      hero.step(intent(), DT);
      lowest = Math.min(lowest, headHeight(hero) - hero.y);
    }
    expect(lowest).toBeLessThan(60); // below the hips
  });

  it("skips the crouch when landing at a run", () => {
    const hero = new Hero(pip);
    run(hero, 1, { move: 1, run: true });
    hero.step(intent({ move: 1, run: true, jump: true }), DT);
    const states = new Set<string>();
    for (let i = 0; i < 150; i++) {
      hero.step(intent({ move: 1, run: true }), DT);
      states.add(hero.state);
    }
    expect(states).toContain("falling");
    expect(states).not.toContain("landing");
    expect(hero.vx).toBe(RUN_SPEED);
  });

  it("waves without disturbing the legs", () => {
    const still = new Hero(pip);
    const waving = new Hero(pip);
    run(still, 1, { move: 1 });
    run(waving, 1, { move: 1, wave: true });
    const x = (hero: Hero, bone: string) => hero.animator.world[pip.skeleton.indexOf(bone) * 6 + 5]!;
    for (const bone of ["footNear", "footFar", "handFar"]) expect(x(waving, bone)).toBeCloseTo(x(still, bone), 9);
    expect(x(waving, "handNear")).toBeGreaterThan(x(still, "handNear") + 25);
  });

  it("stays smooth under random input: no joint jumps in one step", () => {
    // The fastest legitimate blend turns a joint half a circle in 0.06 s, about
    // 0.7 rad per step. A blend that switches sides mid-fade would show 1.4 or more.
    const fastest = 0.8;
    const hero = new Hero(pip);
    const rng = mulberry32(99);
    let held = intent();
    let previous = Float64Array.from(hero.animator.local);
    for (let i = 0; i < 24000; i++) {
      if (rng() < 0.03) held = intent({ move: ([-1, 0, 1] as const)[Math.floor(rng() * 3)]!, run: rng() < 0.5, wave: rng() < 0.3 });
      if (rng() < 0.01) hero.flinch();
      hero.step({ ...held, jump: rng() < 0.02 }, DT);
      const local = hero.animator.local;
      for (let r: number = Channel.Rotation; r < local.length; r += POSE_STRIDE) {
        const turn = Math.abs(Math.sin((local[r]! - previous[r]!) / 2)) * 2;
        // One assertion per failure, not per joint: there are half a million checks here. NaN fails too.
        if (!(turn < fastest)) expect.fail(`${pip.skeleton.bones[Math.floor(r / POSE_STRIDE)]!.name} turned ${turn} rad at step ${i}`);
      }
      previous = Float64Array.from(local);
    }
  });
});

describe("world", () => {
  it("is deterministic for a given seed and input", () => {
    const play = () => {
      const world = new World(pip, vine, mulberry32(4));
      for (let i = 0; i < 1500; i++) world.step(intent({ move: 1, run: i > 300, jump: i % 400 === 0 }), DT);
      return [world.hero.x, world.hero.y, ...world.hero.animator.world, ...world.vines.flatMap((v) => [...v.animator.world]), world.dust.active.length];
    };
    expect(play()).toEqual(play());
  });

  it("bites a hero who lingers in reach, who flinches", () => {
    const bitten = new World(pip, vine, mulberry32(1));
    const safe = new World(pip, vine, mulberry32(1));
    bitten.hero.x = 240;
    safe.hero.x = 100;
    const spine = pip.skeleton.indexOf("spine") * POSE_STRIDE + Channel.Rotation;
    let lean = -Infinity;
    for (let i = 0; i < 120; i++) {
      bitten.step(intent(), DT);
      safe.step(intent(), DT);
      lean = Math.max(lean, bitten.hero.animator.local[spine]! - safe.hero.animator.local[spine]!);
    }
    expect(lean).toBeGreaterThan(0.1);
  });

  it("keeps vines around the hero however far they run", () => {
    const world = new World(pip, vine, mulberry32(2));
    for (let i = 0; i < 6000; i++) world.step(intent({ move: -1, run: true }), DT);
    expect(world.hero.x).toBeLessThan(-10000);
    for (const v of world.vines) expect(Math.abs(v.x - world.hero.x)).toBeLessThanOrEqual(931);
  });
});

describe("pose editor", () => {
  it("drags a thigh and brings the shin and foot along, then resets", () => {
    const hero = new Hero(pip);
    const editor = new PoseEditor(hero.animator);
    const thigh = pip.skeleton.indexOf("thighNear");
    const before = Float64Array.from(hero.animator.world);
    const grip = boneTip(pip.skeleton, hero.animator.world, thigh);

    editor.grab({ x: grip.x - 1, y: grip.y + 8 });
    expect(editor.activeBone).toBe(thigh);
    editor.drag({ x: 100, y: 78 });
    editor.drop();

    const foot = pip.skeleton.indexOf("footNear") * 6 + 5;
    const farFoot = pip.skeleton.indexOf("footFar") * 6 + 5;
    expect(hero.animator.world[foot]!).toBeGreaterThan(before[foot]! + 30);
    expect(hero.animator.world[farFoot]).toBe(before[farFoot]);

    editor.reset();
    hero.animator.world.forEach((v, i) => expect(v).toBeCloseTo(before[i]!, 9));
  });

  it("ignores drags that start on empty space", () => {
    const hero = new Hero(pip);
    const editor = new PoseEditor(hero.animator);
    const before = [...hero.animator.local];
    editor.grab({ x: 500, y: 500 });
    editor.drag({ x: 0, y: 0 });
    expect([...hero.animator.local]).toEqual(before);
  });
});
