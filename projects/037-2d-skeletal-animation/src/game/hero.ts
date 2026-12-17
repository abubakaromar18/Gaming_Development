/**
 * Turns player intent into movement and movement into animation.
 *
 * Gameplay owns position and velocity; animation only reflects them. The
 * locomotion blend is driven by actual ground speed rather than by the stick,
 * so feet stay planted through acceleration and braking.
 */
import { Animator, BlendSpace1D, ClipMotion, getClip, getMask, type AnimationEvent, type Layer, type Rig } from "../core";
import { RUN_SPEED, WALK_SPEED } from "../rigs/pip";
import { approach } from "./approach";

export interface HeroIntent {
  /** -1 left, 0 stand, 1 right. */
  readonly move: -1 | 0 | 1;
  readonly run: boolean;
  /** True only on the step the button went down. */
  readonly jump: boolean;
  readonly wave: boolean;
}

export type HeroState = "grounded" | "rising" | "flipping" | "falling" | "landing";

const ACCELERATION = 900;
const AIR_ACCELERATION = 420;
const GRAVITY = 1500;
const JUMP_SPEED = 440;
const FLIP_SPEED = 400;
/** Facing is an x scale, so a turn sweeps through zero like a paper cut-out. */
const TURN_RATE = 14;
/** Landing slower than this plays the crouch; faster rolls straight into a run. */
const LANDING_MAX_SPEED = 60;

export class Hero {
  readonly animator: Animator;
  x = 0;
  y = 0;
  vx = 0;
  private vy = 0;
  private heading: -1 | 1 = 1;
  private facing = 1;
  private canFlip = false;
  private currentState: HeroState = "grounded";
  private locomotion: BlendSpace1D;
  private readonly body: Layer;
  private readonly arm: Layer;
  private readonly reactions: Layer;

  constructor(private readonly rig: Rig) {
    this.animator = new Animator(rig.skeleton);
    this.body = this.animator.addLayer();
    this.arm = this.animator.addLayer({ mask: getMask(rig, "waveArm") });
    const breathing = this.animator.addLayer({ mode: "additive" });
    this.reactions = this.animator.addLayer({ mode: "additive", mask: getMask(rig, "upperBody") });

    this.locomotion = this.createLocomotion();
    this.body.play(this.locomotion, { fade: 0 });
    breathing.play(new ClipMotion(getClip(rig, "breathe")), { fade: 0 });
    this.animator.evaluate();
  }

  get state(): HeroState {
    return this.currentState;
  }

  get grounded(): boolean {
    return this.currentState === "grounded" || this.currentState === "landing";
  }

  step(intent: HeroIntent, dt: number): AnimationEvent[] {
    this.moveHorizontally(intent, dt);
    if (intent.jump) this.tryJump();
    this.moveVertically(dt);
    this.chooseMotion(intent);

    this.locomotion.setParameter(Math.abs(this.vx));
    this.setWaving(intent.wave);
    this.animator.place(this.x, this.y, this.facing);
    const events = this.animator.update(dt);
    this.animator.evaluate();
    return events;
  }

  /** Plays a hit reaction on top of whatever else is happening. */
  flinch(): void {
    this.reactions.play(new ClipMotion(getClip(this.rig, "flinch")), { fade: 0.04, onEnd: "release" });
  }

  private moveHorizontally(intent: HeroIntent, dt: number): void {
    const target = intent.move * (intent.run ? RUN_SPEED : WALK_SPEED);
    const rate = this.grounded ? ACCELERATION : AIR_ACCELERATION;
    this.vx = approach(this.vx, target, rate * dt);
    this.x += this.vx * dt;
    if (intent.move !== 0) this.heading = intent.move;
    this.facing = approach(this.facing, this.heading, TURN_RATE * dt);
  }

  private tryJump(): void {
    if (this.grounded) {
      this.vy = JUMP_SPEED;
      this.canFlip = true;
      this.currentState = "rising";
      this.body.play(new ClipMotion(getClip(this.rig, "rise")), { fade: 0.07 });
    } else if (this.canFlip) {
      this.vy = FLIP_SPEED;
      this.canFlip = false;
      this.currentState = "flipping";
      this.body.play(new ClipMotion(getClip(this.rig, "flip")), { fade: 0.08 });
    }
  }

  private moveVertically(dt: number): void {
    if (this.grounded) return;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y > 0) return;
    this.y = 0;
    this.vy = 0;
    if (Math.abs(this.vx) < LANDING_MAX_SPEED) {
      this.currentState = "landing";
      this.body.play(new ClipMotion(getClip(this.rig, "land")), { fade: 0.06 });
    } else {
      this.enterLocomotion(0.1);
    }
  }

  private chooseMotion(intent: HeroIntent): void {
    const finished = this.body.current?.finished ?? true;
    if (this.currentState === "landing" && (finished || intent.move !== 0)) {
      this.enterLocomotion(finished ? 0.1 : 0.15);
    }
    const startsFalling = (this.currentState === "rising" && this.vy < 0) || (this.currentState === "flipping" && finished);
    if (startsFalling) {
      this.currentState = "falling";
      this.body.play(new ClipMotion(getClip(this.rig, "fall")), { fade: 0.18 });
    }
  }

  private enterLocomotion(fade: number): void {
    this.currentState = "grounded";
    // A new instance each time: the previous one may still be fading out below.
    this.locomotion = this.createLocomotion();
    this.body.play(this.locomotion, { fade });
  }

  private createLocomotion(): BlendSpace1D {
    return new BlendSpace1D(
      "locomotion",
      this.rig.skeleton.size,
      [
        { at: 0, clip: getClip(this.rig, "idle") },
        { at: WALK_SPEED, clip: getClip(this.rig, "walk") },
        { at: RUN_SPEED, clip: getClip(this.rig, "run") },
      ],
      Math.abs(this.vx),
    );
  }

  private setWaving(waving: boolean): void {
    if (waving && !this.arm.current) this.arm.play(new ClipMotion(getClip(this.rig, "wave")), { fade: 0.18 });
    else if (!waving && this.arm.current) this.arm.release(0.25);
  }
}
