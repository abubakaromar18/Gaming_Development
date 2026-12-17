/**
 * Pip, a small courier with a lantern for a head. Authored facing right.
 *
 * Reading the numbers: the hips and spine point up, so a negative rotation
 * leans forward. Legs and arms hang down, so a positive rotation swings a limb
 * forward, bends an elbow, and lifts a toe; a negative one bends a knee.
 */
import type { BoneTracksSource, RigSource, RotateKey, VectorKey } from "../core";

/**
 * Ground speeds, in units per second, at which the gaits plant their feet. A
 * foot on the ground must move backward exactly as fast as the body moves
 * forward, so these follow from the keys below. tests/pip.test.ts checks them.
 */
export const WALK_SPEED = 80;
export const RUN_SPEED = 300;

/**
 * Delays a looping track by half its cycle. Walking is the same motion on both
 * sides half a step apart, so only the near limbs are authored.
 */
function oppose(keys: readonly RotateKey[]): RotateKey[] {
  const unique = keys.slice(0, -1);
  const duration = keys.at(-1)![0];
  const half = unique.length / 2;
  if (!Number.isInteger(half) || unique[half]![0] !== duration / 2) {
    throw new Error("oppose needs a key exactly halfway through the cycle");
  }
  return keys.map(([time], i) => [time, unique[(i + half) % unique.length]![1]]);
}

/** Both legs of a gait from the keys of the near one. */
function gait(
  thigh: readonly RotateKey[],
  shin: readonly RotateKey[],
  foot: readonly RotateKey[],
): Record<string, BoneTracksSource> {
  return {
    thighNear: { rotate: thigh },
    shinNear: { rotate: shin },
    footNear: { rotate: foot },
    thighFar: { rotate: oppose(thigh) },
    shinFar: { rotate: oppose(shin) },
    footFar: { rotate: oppose(foot) },
  };
}

const walkBob: VectorKey[] = [
  [0, 0, -5], [0.125, 0, -6], [0.25, 0, -3], [0.375, 0, -2.5], [0.5, 0, -5],
  [0.625, 0, -6], [0.75, 0, -3], [0.875, 0, -2.5], [1, 0, -5],
];
const runBob: VectorKey[] = [
  [0, 0, -8], [0.08, 0, -13], [0.16, 0, -6], [0.24, 0, 0], [0.32, 0, -8],
  [0.4, 0, -13], [0.48, 0, -6], [0.56, 0, 0], [0.64, 0, -8],
];
const walkArm: RotateKey[] = [[0, -26], [0.25, -2], [0.5, 24], [0.75, 0], [1, -26]];
const walkForearm: RotateKey[] = [[0, 6], [0.25, 10], [0.5, 26], [0.75, 14], [1, 6]];
const runArm: RotateKey[] = [[0, -62], [0.16, -12], [0.32, 44], [0.48, -8], [0.64, -62]];
const runForearm: RotateKey[] = [[0, 74], [0.16, 66], [0.32, 92], [0.48, 78], [0.64, 74]];

export const pipSource: RigSource = {
  name: "Pip",
  bones: [
    { name: "root" },
    { name: "hips", parent: "root", y: 80, rotation: 90, length: 14 },
    { name: "spine", parent: "hips", x: 14, length: 20 },
    { name: "chest", parent: "spine", x: 20, length: 22 },
    { name: "neck", parent: "chest", x: 22, length: 6 },
    { name: "head", parent: "neck", x: 6, length: 38 },
    { name: "scarf1", parent: "chest", x: 20, y: 5, rotation: 112, length: 17 },
    { name: "scarf2", parent: "scarf1", x: 17, rotation: 14, length: 16 },
    { name: "scarf3", parent: "scarf2", x: 16, rotation: 8, length: 15 },
    { name: "upperArmNear", parent: "chest", x: 15, rotation: -180, length: 24 },
    { name: "forearmNear", parent: "upperArmNear", x: 24, rotation: 8, length: 22 },
    { name: "handNear", parent: "forearmNear", x: 22, length: 7 },
    { name: "upperArmFar", parent: "chest", x: 15, rotation: -180, length: 24 },
    { name: "forearmFar", parent: "upperArmFar", x: 24, rotation: 8, length: 22 },
    { name: "handFar", parent: "forearmFar", x: 22, length: 7 },
    { name: "thighNear", parent: "hips", rotation: -180, length: 38 },
    { name: "shinNear", parent: "thighNear", x: 38, length: 36 },
    { name: "footNear", parent: "shinNear", x: 36, rotation: 90, length: 14 },
    { name: "thighFar", parent: "hips", rotation: -180, length: 38 },
    { name: "shinFar", parent: "thighFar", x: 38, length: 36 },
    { name: "footFar", parent: "shinFar", x: 36, rotation: 90, length: 14 },
  ],
  masks: {
    waveArm: { upperArmNear: 1 },
    // The chest only half-follows, so a flinch softens toward the hips.
    upperBody: { spine: 0.5, chest: 1 },
  },
  clips: {
    idle: {
      duration: 2.4,
      loop: true,
      bones: {
        hips: { translate: [[0, 0, -1.5], [1.2, 0, -3.5], [2.4, 0, -1.5]] },
        spine: { rotate: [[0, -1], [1.2, -4], [2.4, -1]] },
        head: { rotate: [[0, 1], [1.3, 5], [2.4, 1]] },
        scarf1: { rotate: [[0, 44], [1.2, 48], [2.4, 44]] },
        scarf2: { rotate: [[0, -4], [0.5, 3], [1.7, -8], [2.4, -4]] },
        scarf3: { rotate: [[0, 6], [0.8, -8], [2, 10], [2.4, 6]] },
        upperArmNear: { rotate: [[0, 2], [1.2, 7], [2.4, 2]] },
        forearmNear: { rotate: [[0, 10], [1.2, 15], [2.4, 10]] },
        upperArmFar: { rotate: [[0, 6], [1.2, 10], [2.4, 6]] },
        forearmFar: { rotate: [[0, 14], [1.2, 19], [2.4, 14]] },
        // The knees give by just enough to keep the feet still as the hips sink.
        thighNear: { rotate: [[0, 15.4], [1.2, 22], [2.4, 15.4]] },
        shinNear: { rotate: [[0, -20.3], [1.2, -33.6], [2.4, -20.3]] },
        footNear: { rotate: [[0, 4.9], [1.2, 11.6], [2.4, 4.9]] },
        thighFar: { rotate: [[0, 3.2], [1.2, 9.6], [2.4, 3.2]] },
        shinFar: { rotate: [[0, -19.4], [1.2, -33], [2.4, -19.4]] },
        footFar: { rotate: [[0, 16.3], [1.2, 23.4], [2.4, 16.3]] },
      },
    },
    walk: {
      duration: 1,
      loop: true,
      bones: {
        hips: { translate: walkBob },
        spine: { rotate: [[0, -5], [0.25, -3], [0.5, -5], [0.75, -3], [1, -5]] },
        head: { rotate: [[0, 4], [0.25, 2], [0.5, 4], [0.75, 2], [1, 4]] },
        scarf1: { rotate: [[0, 22], [0.25, 28], [0.5, 22], [0.75, 28], [1, 22]] },
        scarf2: { rotate: [[0, -8], [0.25, 8], [0.5, -8], [0.75, 8], [1, -8]] },
        scarf3: { rotate: [[0, 12], [0.25, -12], [0.5, 12], [0.75, -12], [1, 12]] },
        upperArmNear: { rotate: walkArm },
        forearmNear: { rotate: walkForearm },
        upperArmFar: { rotate: oppose(walkArm) },
        forearmFar: { rotate: oppose(walkForearm) },
        ...gait(
          [[0, 30], [0.125, 32.2], [0.25, 20.6], [0.375, 11.9], [0.5, 7.2], [0.625, 2], [0.75, 21.6], [0.875, 39.4], [1, 30]],
          [[0, -17.2], [0.125, -37.4], [0.25, -30.8], [0.375, -29.5], [0.5, -36.8], [0.625, -44.6], [0.75, -72.6], [0.875, -62.4], [1, -17.2]],
          [[0, 5.2], [0.125, 5.2], [0.25, 10.2], [0.375, 17.6], [0.5, 29.6], [0.625, 20.5], [0.75, 1], [0.875, 11.1], [1, 5.2]],
        ),
      },
      events: [
        { time: 0.04, name: "footstep", bone: "footNear" },
        { time: 0.54, name: "footstep", bone: "footFar" },
      ],
    },
    run: {
      duration: 0.64,
      loop: true,
      bones: {
        hips: { translate: runBob },
        spine: { rotate: [[0, -14], [0.16, -11], [0.32, -14], [0.48, -11], [0.64, -14]] },
        chest: { rotate: [[0, -5]] },
        head: { rotate: [[0, 13], [0.16, 9], [0.32, 13], [0.48, 9], [0.64, 13]] },
        scarf1: { rotate: [[0, -4], [0.16, 8], [0.32, -4], [0.48, 8], [0.64, -4]] },
        scarf2: { rotate: [[0, -20], [0.16, 8], [0.32, -20], [0.48, 8], [0.64, -20]] },
        scarf3: { rotate: [[0, 18], [0.16, -24], [0.32, 18], [0.48, -24], [0.64, 18]] },
        upperArmNear: { rotate: runArm },
        forearmNear: { rotate: runForearm },
        upperArmFar: { rotate: oppose(runArm) },
        forearmFar: { rotate: oppose(runForearm) },
        ...gait(
          [[0, 35.7], [0.08, 38.7], [0.16, 8.1], [0.24, -21.7], [0.32, -7.3], [0.4, 42.4], [0.48, 81.6], [0.56, 46.3], [0.64, 35.7]],
          [[0, -23.1], [0.08, -68.2], [0.16, -48.6], [0.24, -29.2], [0.32, -95], [0.4, -140.5], [0.48, -107.3], [0.56, -26], [0.64, -23.1]],
          [[0, -6.6], [0.08, 29.5], [0.16, 22.5], [0.24, -9.1], [0.32, 7.3], [0.4, 28.1], [0.48, 0.7], [0.56, -10.4], [0.64, -6.6]],
        ),
      },
      events: [
        { time: 0.03, name: "footstep", bone: "footNear" },
        { time: 0.35, name: "footstep", bone: "footFar" },
      ],
    },
    rise: {
      duration: 0.3,
      loop: false,
      bones: {
        spine: { rotate: [[0, -10], [0.3, 2]] },
        head: { rotate: [[0, 4], [0.3, 8]] },
        scarf1: { rotate: [[0, 30], [0.3, 58]] },
        scarf2: { rotate: [[0, 0], [0.3, -10]] },
        upperArmNear: { rotate: [[0, -30], [0.2, 118], [0.3, 124]] },
        forearmNear: { rotate: [[0, 20], [0.3, 36]] },
        upperArmFar: { rotate: [[0, -20], [0.2, -48], [0.3, -44]] },
        forearmFar: { rotate: [[0, 20], [0.3, 30]] },
        thighNear: { rotate: [[0, 10], [0.3, 72]] },
        shinNear: { rotate: [[0, -20], [0.3, -88]] },
        footNear: { rotate: [[0, 0], [0.3, -14]] },
        thighFar: { rotate: [[0, -6], [0.3, -16]] },
        shinFar: { rotate: [[0, -8], [0.3, -26]] },
        footFar: { rotate: [[0, -30], [0.3, -50]] },
      },
    },
    flip: {
      duration: 0.5,
      loop: false,
      bones: {
        // A true 360: clip keys are never wrapped, so the somersault goes all the way round.
        hips: { rotate: [[0, 0, [0.3, 0, 0.6, 1]], [0.5, -360]] },
        spine: { rotate: [[0, 0], [0.15, -38], [0.36, -38], [0.5, -4]] },
        chest: { rotate: [[0, 0], [0.15, -24], [0.36, -24], [0.5, 0]] },
        head: { rotate: [[0, 0], [0.15, -14], [0.36, -14], [0.5, 4]] },
        scarf1: { rotate: [[0, 30], [0.25, -20], [0.5, 20]] },
        scarf2: { rotate: [[0, 0], [0.25, -30], [0.5, 0]] },
        upperArmNear: { rotate: [[0, 90], [0.15, 78], [0.36, 78], [0.5, 60]] },
        forearmNear: { rotate: [[0, 30], [0.15, 62], [0.36, 62], [0.5, 20]] },
        upperArmFar: { rotate: [[0, 60], [0.15, 70], [0.36, 70], [0.5, 40]] },
        forearmFar: { rotate: [[0, 30], [0.15, 66], [0.36, 66], [0.5, 20]] },
        thighNear: { rotate: [[0, 60], [0.15, 112], [0.36, 112], [0.5, 34]] },
        shinNear: { rotate: [[0, -80], [0.15, -128], [0.36, -128], [0.5, -40]] },
        thighFar: { rotate: [[0, 20], [0.15, 104], [0.36, 104], [0.5, 8]] },
        shinFar: { rotate: [[0, -60], [0.15, -122], [0.36, -122], [0.5, -30]] },
      },
    },
    fall: {
      duration: 0.5,
      loop: true,
      bones: {
        spine: { rotate: [[0, -8]] },
        head: { rotate: [[0, -6]] },
        // Scarf lags behind the body, so it streams upward on the way down.
        scarf1: { rotate: [[0, -62], [0.25, -54], [0.5, -62]] },
        scarf2: { rotate: [[0, -16], [0.25, 6], [0.5, -16]] },
        scarf3: { rotate: [[0, 16], [0.25, -14], [0.5, 16]] },
        upperArmNear: { rotate: [[0, 112], [0.25, 126], [0.5, 112]] },
        forearmNear: { rotate: [[0, 28], [0.25, 14], [0.5, 28]] },
        upperArmFar: { rotate: [[0, -102], [0.25, -116], [0.5, -102]] },
        forearmFar: { rotate: [[0, 12], [0.25, 22], [0.5, 12]] },
        thighNear: { rotate: [[0, 36], [0.25, 32], [0.5, 36]] },
        shinNear: { rotate: [[0, -34], [0.25, -40], [0.5, -34]] },
        footNear: { rotate: [[0, -6]] },
        thighFar: { rotate: [[0, -6], [0.25, -2], [0.5, -6]] },
        shinFar: { rotate: [[0, -42], [0.25, -48], [0.5, -42]] },
        footFar: { rotate: [[0, -18]] },
      },
    },
    land: {
      duration: 0.34,
      loop: false,
      bones: {
        // Sink fast, recover slowly: the eased-out second half sells the weight.
        hips: { translate: [[0, 0, -22, [0.3, 0, 0.3, 1]], [0.34, 0, -1.5]] },
        spine: { rotate: [[0, -30, [0.3, 0, 0.3, 1]], [0.34, -1]] },
        head: { rotate: [[0, 14, [0.3, 0, 0.3, 1]], [0.34, 1]] },
        scarf1: { rotate: [[0, -10], [0.34, 44]] },
        upperArmNear: { rotate: [[0, -40, [0.3, 0, 0.3, 1]], [0.34, 2]] },
        forearmNear: { rotate: [[0, 30, [0.3, 0, 0.3, 1]], [0.34, 10]] },
        upperArmFar: { rotate: [[0, 54, [0.3, 0, 0.3, 1]], [0.34, 6]] },
        forearmFar: { rotate: [[0, 40, [0.3, 0, 0.3, 1]], [0.34, 14]] },
        thighNear: { rotate: [[0, 51, [0.3, 0, 0.3, 1]], [0.34, 15.4]] },
        shinNear: { rotate: [[0, -89.7, [0.3, 0, 0.3, 1]], [0.34, -20.3]] },
        footNear: { rotate: [[0, 38.7, [0.3, 0, 0.3, 1]], [0.34, 4.9]] },
        thighFar: { rotate: [[0, 34.4, [0.3, 0, 0.3, 1]], [0.34, 3.2]] },
        shinFar: { rotate: [[0, -89.4, [0.3, 0, 0.3, 1]], [0.34, -19.4]] },
        footFar: { rotate: [[0, 55, [0.3, 0, 0.3, 1]], [0.34, 16.3]] },
      },
      events: [{ time: 0, name: "thud", bone: "root" }],
    },
    wave: {
      duration: 0.6,
      loop: true,
      bones: {
        upperArmNear: { rotate: [[0, 102], [0.3, 108], [0.6, 102]] },
        forearmNear: { rotate: [[0, 30], [0.3, 78], [0.6, 30]] },
        handNear: { rotate: [[0, -14], [0.3, 14], [0.6, -14]] },
      },
    },
    breathe: {
      duration: 3.1,
      loop: true,
      bones: {
        chest: {
          rotate: [[0, 0], [1.3, 1.5], [3.1, 0]],
          scale: [[0, 1, 1], [1.3, 1.03, 1.05], [3.1, 1, 1]],
        },
        // Scale reaches every descendant, so the head cancels what the chest adds.
        head: { scale: [[0, 1, 1], [1.3, 0.97, 0.95], [3.1, 1, 1]] },
      },
    },
    flinch: {
      duration: 0.45,
      loop: false,
      bones: {
        spine: { rotate: [[0, 0, [0, 0.6, 0.2, 1]], [0.08, 24, [0.4, 0, 0.3, 1]], [0.45, 0]] },
        chest: { rotate: [[0, 0, [0, 0.6, 0.2, 1]], [0.1, 14, [0.4, 0, 0.3, 1]], [0.45, 0]] },
        head: { rotate: [[0, 0, [0, 0.6, 0.2, 1]], [0.12, 20, [0.4, 0, 0.3, 1]], [0.45, 0]] },
        upperArmNear: { rotate: [[0, 0], [0.1, 34], [0.45, 0]] },
        upperArmFar: { rotate: [[0, 0], [0.1, 48], [0.45, 0]] },
      },
    },
  },
  slots: [
    { name: "far arm", color: "coatDark", limb: { chain: ["upperArmFar", "forearmFar"], radii: [6.5, 5.5, 4.5] } },
    { name: "far hand", color: "gloveDark", bone: "handFar", ellipse: [3, 0, 6, 5] },
    { name: "far leg", color: "trouserDark", limb: { chain: ["thighFar", "shinFar"], radii: [8.5, 6.5, 5] } },
    { name: "far boot", color: "bootDark", bone: "footFar", polygon: [[-7, 9], [3, 9], [6, 3], [15, 1], [16, -6], [-7, -6]] },
    { name: "satchel", color: "satchel", bone: "hips", polygon: [[-12, 16], [10, 19], [12, 3], [-9, 1]] },
    { name: "torso", color: "coat", limb: { chain: ["hips", "spine", "chest"], radii: [11, 12, 13, 8], rings: 4 } },
    { name: "near leg", color: "trouser", limb: { chain: ["thighNear", "shinNear"], radii: [9, 7, 5.5] } },
    { name: "near boot", color: "boot", bone: "footNear", polygon: [[-7, 9], [3, 9], [6, 3], [15, 1], [16, -6], [-7, -6]] },
    { name: "coat hem", color: "coat", bone: "hips", polygon: [[12, 12], [12, -12], [-9, -15], [-12, 2], [-9, 15]] },
    { name: "scarf tail", color: "scarf", limb: { chain: ["scarf1", "scarf2", "scarf3"], radii: [5, 5.5, 6, 3] } },
    { name: "neck", color: "metal", bone: "neck", polygon: [[-3, 6], [8, 5], [8, -5], [-3, -6]] },
    { name: "scarf wrap", color: "scarf", bone: "chest", ellipse: [22, 0, 6.5, 13] },
    { name: "lantern base", color: "metal", bone: "head", polygon: [[0, 14], [5, 16], [5, -16], [0, -14]] },
    { name: "lantern glass", color: "glass", bone: "head", polygon: [[5, 13], [17, 16], [29, 12], [29, -12], [17, -16], [5, -13]] },
    { name: "flame", color: "flame", bone: "head", polygon: [[8, 0], [11, 6], [17, 6], [25, 0], [17, -6], [11, -6]] },
    { name: "near eye", color: "eye", bone: "head", ellipse: [18, -10, 3.6, 1.9] },
    { name: "far eye", color: "eye", bone: "head", ellipse: [18, -3, 3.6, 1.9] },
    { name: "lantern cap", color: "metal", bone: "head", polygon: [[29, 15], [33, 13], [38, 4], [42, 3], [42, -3], [38, -4], [33, -13], [29, -15]] },
    { name: "near arm", color: "coatLight", limb: { chain: ["upperArmNear", "forearmNear"], radii: [7.5, 6, 5] } },
    { name: "near hand", color: "glove", bone: "handNear", ellipse: [3, 0, 6.5, 5.5] },
  ],
  skins: {
    dusk: {
      coat: "#3f7d8c", coatLight: "#4f95a3", coatDark: "#2b5965", trouser: "#4a4560", trouserDark: "#353148",
      boot: "#7a4b35", bootDark: "#573424", glove: "#d9b27c", gloveDark: "#a5855a", satchel: "#8f6239",
      scarf: "#e4573d", metal: "#77809c", glass: "#ffe3a1", flame: "#ffb340", eye: "#2a2233",
    },
    moss: {
      coat: "#6d8043", coatLight: "#849a54", coatDark: "#4b592d", trouser: "#54402f", trouserDark: "#3c2d21",
      boot: "#2f3a40", bootDark: "#20282c", glove: "#e7d9b8", gloveDark: "#b3a789", satchel: "#a34a3a",
      scarf: "#f0c04a", metal: "#59493a", glass: "#cdf5e4", flame: "#4fd1a8", eye: "#1d2b28",
    },
  },
};
