/** Drag a bone, and everything below it follows: forward kinematics by hand. */
import { Channel, pickBone, POSE_STRIDE, resetDelta, rotationToward, wrapAngle, type Animator, type Vec2 } from "../core";

const PICK_RADIUS = 12;

export class PoseEditor {
  private hoveredBone: number | null = null;
  private dragging = false;

  constructor(private readonly animator: Animator) {}

  /** The bone under the pointer, or the one being dragged. */
  get activeBone(): number | null {
    return this.hoveredBone;
  }

  hover(point: Vec2): void {
    if (!this.dragging) this.hoveredBone = pickBone(this.animator.skeleton, this.animator.world, point, PICK_RADIUS);
  }

  grab(point: Vec2): void {
    this.hover(point);
    this.dragging = this.hoveredBone !== null;
  }

  /** Turns the grabbed bone to aim at `point`. Stored as an offset, so clips still play on top. */
  drag(point: Vec2): void {
    const bone = this.hoveredBone;
    if (!this.dragging || bone === null) return;
    const { skeleton, local, placement, world, offsets } = this.animator;
    const rotation = rotationToward(skeleton, local, placement, world, bone, point);
    if (rotation === null) return;
    const channel = bone * POSE_STRIDE + Channel.Rotation;
    offsets[channel]! += wrapAngle(rotation - local[channel]!);
    this.animator.evaluate();
  }

  drop(): void {
    this.dragging = false;
  }

  reset(): void {
    resetDelta(this.animator.offsets);
    this.animator.evaluate();
  }
}
