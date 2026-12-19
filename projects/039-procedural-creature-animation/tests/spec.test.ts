import { describe, expect, it } from "vitest";
import { CENTIPEDE, LIZARD, profileFrom, SNAKE, SPECIES, SpecError, validateSpec, type CreatureSpec } from "../src/core";

function expectSpecError(spec: CreatureSpec, path: string): void {
  try {
    validateSpec(spec);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    expect((error as SpecError).path).toBe(path);
    return;
  }
  throw new Error(`expected a SpecError at ${path}`);
}

describe("validateSpec", () => {
  it.each(SPECIES.map((s) => [s.name, s] as const))("accepts the built-in %s", (_, spec) => {
    expect(validateSpec(spec)).toBe(spec);
  });

  it("names the field that is wrong", () => {
    expectSpecError({ ...LIZARD, name: " " }, "name");
    expectSpecError({ ...LIZARD, spacing: 0 }, "spacing");
    expectSpecError({ ...LIZARD, profile: [3] }, "profile");
    expectSpecError({ ...LIZARD, profile: [0, 3, 3] }, "profile[0]");
    expectSpecError({ ...LIZARD, profile: [3, Number.NaN, 3] }, "profile[1]");
    expectSpecError({ ...SNAKE, locomotion: { ...SNAKE.locomotion, swayWavelength: -1 } }, "locomotion.swayWavelength");
    expectSpecError({ ...LIZARD, gait: { ...LIZARD.gait!, joinFraction: 2 } }, "gait.joinFraction");
    expectSpecError({ ...LIZARD, gait: { ...LIZARD.gait!, emergencyFactor: 1 } }, "gait.emergencyFactor");
  });

  it("reports which leg is broken", () => {
    const legs = [...LIZARD.legs];
    legs[2] = { ...legs[2]!, anchor: 99 };
    expectSpecError({ ...LIZARD, legs }, "legs[2].anchor");
    legs[2] = { ...LIZARD.legs[2]!, segments: [10, -1] };
    expectSpecError({ ...LIZARD, legs }, "legs[2].segments[1]");
    legs[2] = { ...LIZARD.legs[2]!, rest: { forward: 40, outward: 40 } };
    expectSpecError({ ...LIZARD, legs }, "legs[2].rest");
  });

  it("requires a gait exactly when there are legs", () => {
    expectSpecError({ ...CENTIPEDE, gait: undefined }, "gait");
    expect(() => validateSpec({ ...SNAKE, gait: undefined })).not.toThrow();
  });

  it("rejects a body too wide to bend that far without folding", () => {
    expectSpecError({ ...LIZARD, profile: LIZARD.profile.map((w) => w * 3) }, "maxBend");
  });

  it("keeps the pivot no faster than the full turn rate", () => {
    expectSpecError({ ...LIZARD, locomotion: { ...LIZARD.locomotion, pivotRate: 99 } }, "locomotion.pivotRate");
  });

  it("rejects a turning circle tighter than the spine can follow", () => {
    expectSpecError({ ...LIZARD, locomotion: { ...LIZARD.locomotion, minTurnRadius: 5 } }, "locomotion.minTurnRadius");
  });
});

describe("profileFrom", () => {
  it("interpolates widths between control points", () => {
    expect(profileFrom(5, [
      [0, 4],
      [0.5, 8],
      [1, 0],
    ])).toEqual([4, 6, 8, 4, 0]);
  });
});
