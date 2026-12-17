/**
 * Parses untrusted rig data into a `Rig`, or fails with the exact path at fault.
 *
 * Everything that can go wrong with authored data is caught here, once, so the
 * per-frame code can index arrays without defensive checks.
 */
import type { BoneTrack, Clip, ClipEvent } from "./clip";
import { degToRad } from "./math";
import { buildLimb } from "./mesh";
import { Channel } from "./pose";
import type { Rig, Shape, Skin, Slot } from "./rig";
import { RigError } from "./rigError";
import { Skeleton, type BoneDef } from "./skeleton";
import { buildTrack, type Curve, type Key } from "./track";

const DEFAULT_RINGS = 8;
const SEAM_TOLERANCE = 1e-6;

type Dict = Readonly<Record<string, unknown>>;

export function loadRig(source: unknown): Rig {
  const root = object(source, "rig");
  const skeleton = new Skeleton(array(root.bones, "bones").map(readBone));
  const skins = mapOf(root.skins, "skins", readSkin);
  const slots = array(root.slots ?? [], "slots").map((slot, i) => readSlot(slot, `slots[${i}]`, skeleton));
  for (const [skinName, skin] of skins) {
    for (const slot of slots) {
      if (!skin.has(slot.color)) throw new RigError(`skins.${skinName}`, `missing color "${slot.color}" used by slot "${slot.name}"`);
    }
  }
  return {
    name: string(root.name, "name"),
    skeleton,
    clips: mapOf(root.clips, "clips", (clip, path, name) => readClip(clip, path, name, skeleton)),
    masks: mapOf(root.masks, "masks", (mask, path) => readMask(mask, path, skeleton)),
    slots,
    skins,
  };
}

function readBone(value: unknown, index: number): BoneDef {
  const path = `bones[${index}]`;
  const bone = object(value, path);
  return {
    name: string(bone.name, `${path}.name`),
    parent: bone.parent === undefined ? null : string(bone.parent, `${path}.parent`),
    x: number(bone.x ?? 0, `${path}.x`),
    y: number(bone.y ?? 0, `${path}.y`),
    rotation: degToRad(number(bone.rotation ?? 0, `${path}.rotation`)),
    scaleX: number(bone.scaleX ?? 1, `${path}.scaleX`),
    scaleY: number(bone.scaleY ?? 1, `${path}.scaleY`),
    length: atLeastZero(bone.length ?? 0, `${path}.length`),
  };
}

function readMask(value: unknown, path: string, skeleton: Skeleton): Float64Array {
  const weights: Record<string, number> = {};
  for (const [bone, raw] of Object.entries(object(value, path))) {
    boneIndex(skeleton, bone, path);
    const weight = number(raw, `${path}.${bone}`);
    if (weight < 0 || weight > 1) throw new RigError(`${path}.${bone}`, "weight must be between 0 and 1");
    weights[bone] = weight;
  }
  return skeleton.maskFrom(weights);
}

function readSkin(value: unknown, path: string): Skin {
  return new Map(Object.entries(object(value, path)).map(([key, color]) => [key, string(color, `${path}.${key}`)]));
}

function readSlot(value: unknown, path: string, skeleton: Skeleton): Slot {
  const slot = object(value, path);
  const name = string(slot.name, `${path}.name`);
  const color = string(slot.color, `${path}.color`);
  const given = ["ellipse", "polygon", "limb"].filter((key) => slot[key] !== undefined);
  if (given.length !== 1) throw new RigError(path, "needs exactly one of ellipse, polygon, or limb");

  if (slot.limb !== undefined) {
    const limb = object(slot.limb, `${path}.limb`);
    const rings = number(limb.rings ?? DEFAULT_RINGS, `${path}.limb.rings`);
    if (!Number.isInteger(rings) || rings < 1) throw new RigError(`${path}.limb.rings`, "must be a whole number of at least 1");
    const chain = array(limb.chain, `${path}.limb.chain`).map((bone, i) => string(bone, `${path}.limb.chain[${i}]`));
    const radii = array(limb.radii, `${path}.limb.radii`).map((r, i) => atLeastZero(r, `${path}.limb.radii[${i}]`));
    return { kind: "mesh", name, color, mesh: buildLimb(skeleton, { chain, radii, rings }) };
  }
  const bone = boneIndex(skeleton, string(slot.bone, `${path}.bone`), `${path}.bone`);
  return { kind: "shape", name, color, bone, shape: readShape(slot, path) };
}

function readShape(slot: Dict, path: string): Shape {
  if (slot.ellipse !== undefined) {
    const [x, y, rx, ry] = numbers(slot.ellipse, `${path}.ellipse`, 4) as [number, number, number, number];
    if (rx <= 0 || ry <= 0) throw new RigError(`${path}.ellipse`, "radii must be positive");
    return { kind: "ellipse", x, y, rx, ry };
  }
  const points = array(slot.polygon, `${path}.polygon`).map((p, i) => numbers(p, `${path}.polygon[${i}]`, 2) as [number, number]);
  if (points.length < 3) throw new RigError(`${path}.polygon`, "needs at least three points");
  return { kind: "polygon", points };
}

function readClip(value: unknown, path: string, name: string, skeleton: Skeleton): Clip {
  const clip = object(value, path);
  const duration = number(clip.duration, `${path}.duration`);
  if (duration <= 0) throw new RigError(`${path}.duration`, "must be positive");
  if (typeof clip.loop !== "boolean") throw new RigError(`${path}.loop`, "must be true or false");
  const context: TrackContext = {
    duration,
    loop: clip.loop,
    defaultCurve: readCurve(clip.curve ?? "smooth", `${path}.curve`),
  };

  const tracks: BoneTrack[] = [];
  for (const [boneName, raw] of Object.entries(object(clip.bones, `${path}.bones`))) {
    const bonePath = `${path}.bones.${boneName}`;
    const bone = boneIndex(skeleton, boneName, bonePath);
    for (const [channelName, keys] of Object.entries(object(raw, bonePath))) {
      const channels = CHANNELS.get(channelName);
      if (!channels) throw new RigError(`${bonePath}.${channelName}`, "unknown channel, expected rotate, translate, or scale");
      tracks.push(...readTracks(keys, `${bonePath}.${channelName}`, bone, channels, context));
    }
  }

  const events = array(clip.events ?? [], `${path}.events`)
    .map((event, i) => readEvent(event, `${path}.events[${i}]`, duration, skeleton))
    .sort((a, b) => a.time - b.time);
  return { name, duration, loop: clip.loop, tracks, events };
}

function readEvent(value: unknown, path: string, duration: number, skeleton: Skeleton): ClipEvent {
  const event = object(value, path);
  const time = number(event.time, `${path}.time`);
  if (time < 0 || time > duration) throw new RigError(`${path}.time`, `must lie within 0..${duration}`);
  return {
    time,
    name: string(event.name, `${path}.name`),
    bone: event.bone === undefined ? null : boneIndex(skeleton, string(event.bone, `${path}.bone`), `${path}.bone`),
  };
}

interface TrackContext {
  readonly duration: number;
  readonly loop: boolean;
  readonly defaultCurve: Curve;
}

/** Authored channels and the pose channels each one drives. */
const CHANNELS: ReadonlyMap<string, readonly Channel[]> = new Map<string, readonly Channel[]>([
  ["rotate", [Channel.Rotation]],
  ["translate", [Channel.X, Channel.Y]],
  ["scale", [Channel.ScaleX, Channel.ScaleY]],
]);

/** Splits tuple keys like [time, x, y, curve?] into one scalar track per channel. */
function readTracks(
  value: unknown,
  path: string,
  bone: number,
  channels: readonly Channel[],
  { duration, loop, defaultCurve }: TrackContext,
): BoneTrack[] {
  const raw = array(value, path);
  if (raw.length === 0) throw new RigError(path, "needs at least one key");
  const width = 1 + channels.length;
  const keys = raw.map((item, i) => {
    const keyPath = `${path}[${i}]`;
    const tuple = array(item, keyPath);
    const curve = tuple.length > width ? readCurve(tuple[width], `${keyPath}.curve`) : defaultCurve;
    const [time, ...values] = numbers(tuple.slice(0, width), keyPath, width) as [number, ...number[]];
    return { time, values, curve };
  });
  keys.forEach(({ time }, i) => {
    if (time < 0 || time > duration) throw new RigError(`${path}[${i}]`, `time must lie within 0..${duration}`);
    if (i > 0 && time <= keys[i - 1]!.time) throw new RigError(`${path}[${i}]`, "key times must increase");
  });

  return channels.map((channel, c) => {
    const isRotation = channel === Channel.Rotation;
    const track: Key[] = keys.map(({ time, values, curve }) => ({
      time,
      value: isRotation ? degToRad(values[c]!) : values[c]!,
      curve,
    }));
    if (loop && track.length > 1) assertSeamCloses(track, path, duration, isRotation);
    return { bone, channel, track: buildTrack(track, loop) };
  });
}

/** A looping track must end where it began, or the character twitches every cycle. */
function assertSeamCloses(track: readonly Key[], path: string, duration: number, isRotation: boolean): void {
  const first = track[0]!;
  const last = track.at(-1)!;
  if (first.time !== 0 || last.time !== duration) {
    throw new RigError(path, `looping tracks need keys at 0 and ${duration}`);
  }
  const gap = last.value - first.value;
  const turn = Math.PI * 2;
  const error = isRotation ? gap - Math.round(gap / turn) * turn : gap;
  if (Math.abs(error) > SEAM_TOLERANCE) throw new RigError(path, "looping track does not end on its starting value");
}

function readCurve(value: unknown, path: string): Curve {
  if (value === "stepped" || value === "linear" || value === "smooth") return value;
  if (typeof value === "string") throw new RigError(path, `unknown curve "${value}"`);
  const [x1, y1, x2, y2] = numbers(value, path, 4) as [number, number, number, number];
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) throw new RigError(path, "bezier x values must lie within 0..1");
  return [x1, y1, x2, y2];
}

// --- Primitive readers: narrow `unknown`, or name the path that is wrong. ---

function object(value: unknown, path: string): Dict {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new RigError(path, "expected an object");
  return value as Dict;
}

function array(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RigError(path, "expected an array");
  return value;
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string" || value === "") throw new RigError(path, "expected a non-empty string");
  return value;
}

function number(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new RigError(path, "expected a finite number");
  return value;
}

function atLeastZero(value: unknown, path: string): number {
  const result = number(value, path);
  if (result < 0) throw new RigError(path, "must not be negative");
  return result;
}

function numbers(value: unknown, path: string, count: number): number[] {
  const list = array(value, path);
  if (list.length !== count) throw new RigError(path, `expected ${count} numbers, got ${list.length}`);
  return list.map((item, i) => number(item, `${path}[${i}]`));
}

function boneIndex(skeleton: Skeleton, name: string, path: string): number {
  if (!skeleton.has(name)) throw new RigError(path, `unknown bone "${name}"`);
  return skeleton.indexOf(name);
}

function mapOf<T>(value: unknown, path: string, read: (item: unknown, path: string, name: string) => T): ReadonlyMap<string, T> {
  return new Map(Object.entries(object(value ?? {}, path)).map(([name, item]) => [name, read(item, `${path}.${name}`, name)]));
}
