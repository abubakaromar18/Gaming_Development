/** Draws an animator's current pose. Reads state, never changes it. */
import { boneOrigin, boneTip, MAT, RigError, skinMesh, type Animator, type Rig, type Shape, type Skin } from "../core";

export class RigRenderer {
  /** One reusable buffer of skinned vertices per mesh slot. */
  private readonly buffers: ReadonlyMap<string, Float64Array>;

  constructor(private readonly rig: Rig) {
    this.buffers = new Map(
      rig.slots.flatMap((slot) => (slot.kind === "mesh" ? [[slot.name, new Float64Array(slot.mesh.bind.length)] as const] : [])),
    );
  }

  draw(ctx: CanvasRenderingContext2D, animator: Animator, skinName: string): void {
    const skin = this.skin(skinName);
    for (const slot of this.rig.slots) {
      ctx.fillStyle = skin.get(slot.color)!;
      ctx.beginPath();
      if (slot.kind === "mesh") {
        const vertices = this.buffers.get(slot.name)!;
        skinMesh(slot.mesh, animator.skin, vertices);
        for (const v of slot.mesh.outline) ctx.lineTo(vertices[v * 2]!, vertices[v * 2 + 1]!);
        ctx.closePath();
        // Nonzero winding keeps a sharply folded elbow solid.
        ctx.fill("nonzero");
      } else {
        ctx.save();
        const o = slot.bone * MAT;
        const m = animator.world;
        ctx.transform(m[o]!, m[o + 1]!, m[o + 2]!, m[o + 3]!, m[o + 4]!, m[o + 5]!);
        traceShape(ctx, slot.shape);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  /** Wireframe of every skinned mesh. Call after `draw`, which fills the buffers. */
  drawMeshes(ctx: CanvasRenderingContext2D): void {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.lineWidth = 0.4;
    ctx.beginPath();
    for (const slot of this.rig.slots) {
      if (slot.kind !== "mesh") continue;
      const vertices = this.buffers.get(slot.name)!;
      const { triangles } = slot.mesh;
      for (let t = 0; t < triangles.length; t += 3) {
        for (let corner = 0; corner < 3; corner++) {
          const v = triangles[t + corner]! * 2;
          if (corner === 0) ctx.moveTo(vertices[v]!, vertices[v + 1]!);
          else ctx.lineTo(vertices[v]!, vertices[v + 1]!);
        }
        ctx.closePath();
      }
    }
    ctx.stroke();
  }

  private skin(name: string): Skin {
    const skin = this.rig.skins.get(name);
    if (!skin) throw new RigError("skins", `rig "${this.rig.name}" has no skin "${name}"`);
    return skin;
  }
}

function traceShape(ctx: CanvasRenderingContext2D, shape: Shape): void {
  if (shape.kind === "ellipse") {
    ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, Math.PI * 2);
    return;
  }
  for (const [x, y] of shape.points) ctx.lineTo(x, y);
  ctx.closePath();
}

/** Draws each bone as a kite from joint to tip, highlighting one. */
export function drawBones(ctx: CanvasRenderingContext2D, animator: Animator, highlighted: number | null): void {
  ctx.lineWidth = 0.7;
  for (let i = 0; i < animator.skeleton.size; i++) {
    const a = boneOrigin(animator.world, i);
    const b = boneTip(animator.skeleton, animator.world, i);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    ctx.fillStyle = i === highlighted ? "rgba(255, 209, 102, 0.95)" : "rgba(240, 244, 255, 0.5)";
    ctx.strokeStyle = "rgba(15, 18, 28, 0.9)";
    ctx.beginPath();
    if (length > 0) {
      const half = Math.min(3.5, length * 0.15);
      const nx = (-dy / length) * half;
      const ny = (dx / length) * half;
      const shoulder = 0.2;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + dx * shoulder + nx, a.y + dy * shoulder + ny);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(a.x + dx * shoulder - nx, a.y + dy * shoulder - ny);
      ctx.closePath();
    }
    ctx.moveTo(a.x + 1.6, a.y);
    ctx.arc(a.x, a.y, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
