/** A named animation: tracks that drive bone channels, plus timed events. */
import { POSE_STRIDE, resetDelta, type Channel, type Pose } from "./pose";
import { sampleTrack, type Track } from "./track";

export interface BoneTrack {
  readonly bone: number;
  readonly channel: Channel;
  readonly track: Track;
}

export interface ClipEvent {
  readonly time: number;
  readonly name: string;
  /** Optional bone the event happens at, such as the foot that landed. */
  readonly bone: number | null;
}

export interface Clip {
  readonly name: string;
  readonly duration: number;
  readonly loop: boolean;
  readonly tracks: readonly BoneTrack[];
  /** Sorted by time. */
  readonly events: readonly ClipEvent[];
}

/** Maps an ever-increasing playhead onto the clip: wrap loops, clamp one-shots. */
export function clipTime(clip: Clip, playhead: number): number {
  return clip.loop ? playhead % clip.duration : Math.min(playhead, clip.duration);
}

/** Writes the clip's delta pose. Channels with no track stay at identity. */
export function sampleClip(clip: Clip, playhead: number, out: Pose): void {
  resetDelta(out);
  const time = clipTime(clip, playhead);
  for (const { bone, channel, track } of clip.tracks) {
    out[bone * POSE_STRIDE + channel] = sampleTrack(track, time);
  }
}

/**
 * Reports every event in the half-open span [from, to) of the unwrapped
 * playhead. Consecutive updates share a boundary, so each event fires exactly
 * once however time is sliced, including frames long enough to cross several
 * loops. A one-shot also fires events placed exactly on its end.
 */
export function eventsBetween(clip: Clip, from: number, to: number, emit: (event: ClipEvent) => void): void {
  if (clip.events.length === 0 || to <= from) return;
  if (!clip.loop) {
    const reachesEnd = from < clip.duration && to >= clip.duration;
    for (const event of clip.events) {
      if (event.time >= from && (event.time < to || reachesEnd)) emit(event);
    }
    return;
  }
  // An event on the seam (time === duration) belongs to the cycle before.
  const firstCycle = Math.max(0, Math.floor(from / clip.duration) - 1);
  const lastCycle = Math.floor(to / clip.duration);
  for (let cycle = firstCycle; cycle <= lastCycle; cycle++) {
    for (const event of clip.events) {
      const at = cycle * clip.duration + event.time;
      if (at >= from && at < to) emit(event);
    }
  }
}
