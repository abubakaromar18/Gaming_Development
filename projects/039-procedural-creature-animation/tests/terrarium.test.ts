import { describe, expect, it } from "vitest";
import { distance, LIZARD, mulberry32, SPECIES, vec } from "../src/core";
import { MAX_RESIDENTS, Terrarium } from "../src/game/terrarium";
import { STEP } from "./helpers";

const ARENA = { width: 960, height: 540, margin: 60 };

function snapshot(terrarium: Terrarium) {
  return terrarium.residents.map((r) => r.creature.outline());
}

describe("Terrarium", () => {
  it("replays identically from the same seed and inputs", () => {
    const run = () => {
      const terrarium = new Terrarium(ARENA, mulberry32(39), SPECIES);
      for (let i = 0; i < 1200; i++) terrarium.step(STEP, i > 600 ? vec(200, 200) : null);
      return snapshot(terrarium);
    };
    expect(run()).toEqual(run());
  });

  it("sends only the selected creature to the pointer", () => {
    const terrarium = new Terrarium(ARENA, mulberry32(1), [LIZARD, LIZARD]);
    terrarium.selectNext();
    for (let i = 0; i < 1200; i++) terrarium.step(STEP, vec(100, 100));
    const [first, second] = terrarium.residents;
    expect(distance(second!.creature.position, vec(100, 100))).toBeLessThan(LIZARD.locomotion.stopRadius * 1.5);
    expect(first!.creature.position).not.toEqual(second!.creature.position);
  });

  it("caps the population", () => {
    const terrarium = new Terrarium(ARENA, mulberry32(2), []);
    for (let i = 0; i < MAX_RESIDENTS; i++) expect(terrarium.spawn(LIZARD)).not.toBeNull();
    expect(terrarium.spawn(LIZARD)).toBeNull();
  });

  it("keeps wanderers inside the arena", () => {
    const terrarium = new Terrarium(ARENA, mulberry32(3), [...SPECIES, ...SPECIES]);
    for (let i = 0; i < 120 * 60; i++) {
      terrarium.step(STEP, null);
      for (const { creature } of terrarium.residents) {
        expect(creature.position.x).toBeGreaterThan(0);
        expect(creature.position.x).toBeLessThan(ARENA.width);
        expect(creature.position.y).toBeGreaterThan(0);
        expect(creature.position.y).toBeLessThan(ARENA.height);
      }
    }
  });
});
