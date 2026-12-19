import { add, fromAngle, scale, type Creature, type Leg, type Vec2 } from "../core";
import type { Look } from "./looks";

const SHADOW = { x: 4, y: 6 };

function trace(ctx: CanvasRenderingContext2D, points: readonly Vec2[], close = true): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (close) ctx.closePath();
}

/** Point on the body's flank at joint `i`: side +1 or -1, `reach` as a fraction of the half-width. */
function flank(creature: Creature, i: number, side: number, reach: number): Vec2 {
  const angle = creature.spine.tangentAt(i) + (side * Math.PI) / 2;
  return add(creature.spine.joints[i]!, fromAngle(angle, creature.spec.profile[i]! * reach));
}

/**
 * Draws a creature entirely from simulation state: the outline polygon, the
 * IK-solved leg joints, and the spine. Nothing here is authored per frame.
 */
export class CreatureRenderer {
  constructor(private readonly look: Look) {}

  draw(ctx: CanvasRenderingContext2D, creature: Creature, time: number, highlighted: boolean): void {
    const outline = creature.outline();

    ctx.save();
    ctx.translate(SHADOW.x, SHADOW.y);
    ctx.fillStyle = "rgba(40, 28, 10, 0.22)";
    trace(ctx, outline);
    ctx.fill();
    ctx.restore();

    for (const leg of creature.legs) this.drawLeg(ctx, leg);

    if (highlighted) {
      ctx.strokeStyle = "rgba(255, 250, 220, 0.85)";
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      trace(ctx, outline);
      ctx.stroke();
    }

    ctx.fillStyle = this.look.body;
    trace(ctx, outline);
    ctx.fill();
    ctx.save();
    ctx.clip();
    this.drawPattern(ctx, creature);
    ctx.restore();
    ctx.strokeStyle = this.look.outline;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.stroke();

    this.drawFace(ctx, creature, time);
  }

  private drawLeg(ctx: CanvasRenderingContext2D, leg: Leg): void {
    if (this.look.legWidth <= 0) return;
    const joints = leg.joints;
    const foot = joints[joints.length - 1]!;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = this.look.leg;
    for (let i = 0; i < joints.length - 1; i++) {
      ctx.lineWidth = this.look.legWidth * (1 - i * 0.25);
      trace(ctx, [joints[i]!, joints[i + 1]!], false);
      ctx.stroke();
    }

    // A lifted foot grows slightly and casts a separate shadow on the ground.
    const lift = leg.lift;
    if (lift > 0.1) {
      ctx.fillStyle = "rgba(40, 28, 10, 0.18)";
      ctx.beginPath();
      ctx.arc(foot.x + lift * 0.8, foot.y + lift, this.look.legWidth * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = this.look.leg;
    ctx.beginPath();
    ctx.arc(foot.x, foot.y, this.look.legWidth * 0.55 + lift * 0.25, 0, Math.PI * 2);
    ctx.fill();

    if (this.look.toes > 0) {
      const shin = joints[joints.length - 2]!;
      const pointing = Math.atan2(foot.y - shin.y, foot.x - shin.x);
      const spread = 1.3;
      ctx.lineWidth = 1.4;
      for (let t = 0; t < this.look.toes; t++) {
        const angle = pointing - spread / 2 + (spread * t) / (this.look.toes - 1);
        trace(ctx, [foot, add(foot, fromAngle(angle, this.look.toeLength))], false);
        ctx.stroke();
      }
    }
  }

  private drawPattern(ctx: CanvasRenderingContext2D, creature: Creature): void {
    const { joints } = creature.spine;
    const { profile, spacing } = creature.spec;
    ctx.fillStyle = this.look.patternColor;
    ctx.strokeStyle = this.look.patternColor;
    switch (this.look.pattern) {
      case "spots":
        for (let i = 2; i < joints.length - 3; i++) {
          const p = flank(creature, i, i % 2 === 0 ? 1 : -1, 0.45);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(1, profile[i]! * 0.28), 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case "bands":
        ctx.lineWidth = spacing * 1.2;
        for (let i = 4; i < joints.length - 1; i += 4) {
          trace(ctx, [flank(creature, i, 1, 1.2), flank(creature, i, -1, 1.2)], false);
          ctx.stroke();
        }
        break;
      case "plates":
        ctx.lineWidth = 1.2;
        for (let i = 1; i < joints.length - 1; i++) {
          trace(ctx, [flank(creature, i, 1, 1.1), joints[i]!, flank(creature, i, -1, 1.1)], false);
          ctx.stroke();
        }
        break;
    }
  }

  private drawFace(ctx: CanvasRenderingContext2D, creature: Creature, time: number): void {
    const head = creature.spine.joints[0]!;
    const angle = creature.spine.tangentAt(0);
    const width = creature.spec.profile[0]!;
    const forward = fromAngle(angle);

    // A snake tastes the air in short flicks while it moves.
    if (this.look.tongue && creature.speed > 5 && Math.sin(time * 7) > 0.55) {
      const base = add(head, scale(forward, width * 0.9));
      const tip = add(base, scale(forward, width * 1.1));
      ctx.strokeStyle = "#b8283a";
      ctx.lineWidth = 1.2;
      trace(ctx, [base, tip], false);
      ctx.stroke();
      for (const side of [1, -1]) {
        trace(ctx, [tip, add(tip, fromAngle(angle + side * 0.5, width * 0.45))], false);
        ctx.stroke();
      }
    }

    for (const side of [1, -1]) {
      const eye = add(add(head, scale(forward, width * 0.35)), fromAngle(angle + (side * Math.PI) / 2, width * 0.55));
      ctx.fillStyle = this.look.eye;
      ctx.beginPath();
      ctx.arc(eye.x, eye.y, Math.max(1.6, width * 0.2), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
      ctx.beginPath();
      ctx.arc(eye.x - 0.6, eye.y - 0.6, 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Constraint overlay: spine joints, leg chains, rest spots, and landing targets. */
export function drawDebug(ctx: CanvasRenderingContext2D, creature: Creature): void {
  const { joints } = creature.spine;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(20, 30, 60, 0.8)";
  trace(ctx, joints, false);
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  for (const joint of joints) {
    ctx.beginPath();
    ctx.arc(joint.x, joint.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const frames = creature.legFrames();
  creature.legs.forEach((leg, i) => {
    const rest = frames[i]!.rest;
    ctx.strokeStyle = "rgba(30, 90, 200, 0.9)";
    trace(ctx, [add(rest, { x: -3, y: -3 }), add(rest, { x: 3, y: 3 })], false);
    ctx.stroke();
    trace(ctx, [add(rest, { x: -3, y: 3 }), add(rest, { x: 3, y: -3 })], false);
    ctx.stroke();

    ctx.strokeStyle = leg.stepping ? "rgba(240, 120, 20, 0.95)" : "rgba(20, 20, 20, 0.6)";
    trace(ctx, leg.joints, false);
    ctx.stroke();
    if (leg.stepping) {
      ctx.beginPath();
      ctx.arc(leg.landing.x, leg.landing.y, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  });

  const head = joints[0]!;
  const v = creature.velocity;
  ctx.strokeStyle = "rgba(200, 30, 60, 0.9)";
  trace(ctx, [head, add(head, scale(v, 0.3))], false);
  ctx.stroke();
}
