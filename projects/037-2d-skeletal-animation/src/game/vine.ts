/** A potted plant that sways, turns to face the hero, and snaps when approached. */
import { Animator, ClipMotion, getClip, type AnimationEvent, type Layer, type Rig } from "../core";
import { approach } from "./approach";

const SNAP_RANGE = 105;
const COOLDOWN_SECONDS = 1.1;
const TURN_RATE = 5;

export class Vine {
  readonly animator: Animator;
  private readonly attack: Layer;
  private facing = -1;
  private cooldown = 0;

  constructor(
    private readonly rig: Rig,
    public x: number,
    swayOffset: number,
  ) {
    this.animator = new Animator(rig.skeleton);
    const sway = getClip(rig, "sway");
    this.animator.addLayer().play(new ClipMotion(sway, { startAt: swayOffset * sway.duration }), { fade: 0 });
    this.attack = this.animator.addLayer();
  }

  step(heroX: number, dt: number): AnimationEvent[] {
    const gap = heroX - this.x;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const attacking = this.attack.current !== null;
    if (!attacking) this.facing = approach(this.facing, gap < 0 ? -1 : 1, TURN_RATE * dt);
    if (!attacking && this.cooldown === 0 && Math.abs(gap) < SNAP_RANGE) {
      this.attack.play(new ClipMotion(getClip(this.rig, "snap")), { fade: 0.08, onEnd: "release" });
      this.cooldown = COOLDOWN_SECONDS;
    }
    this.animator.place(this.x, 0, this.facing);
    const events = this.animator.update(dt);
    this.animator.evaluate();
    return events;
  }
}
