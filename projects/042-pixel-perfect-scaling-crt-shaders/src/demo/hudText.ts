import type { FramePlan } from "../core";

export interface HudState {
  readonly plan: FramePlan;
  readonly crtPreset: string;
  readonly aspectLabel: string;
  readonly theme: string;
  readonly pattern: boolean;
  readonly paused: boolean;
  /** Virtual pixel under the pointer, if it's over the picture. */
  readonly pointer: { x: number; y: number } | null;
  readonly frameMs: number;
}

const scale = (n: number): string => (Number.isInteger(n) ? `${n}` : n.toFixed(2));

/** The overlay text, as lines. Pure so the wording and numbers can be tested. */
export function hudLines(s: HudState): string[] {
  const { plan } = s;
  const vp = plan.viewport;
  const lines = [
    `window   ${plan.output.width}×${plan.output.height} device px`,
    `picture  ${vp.width}×${vp.height} at (${vp.x}, ${vp.y})  scale ${scale(vp.scaleX)}×${scale(vp.scaleY)}${vp.integer ? " (integer)" : ""}`,
    `pixels   ${plan.spans.x.join("/")} × ${plan.spans.y.join("/")} px each with nearest sampling`,
    `filter   ${plan.filter}   crt ${s.crtPreset}   aspect ${s.aspectLabel}   palette ${s.theme}`,
    `pointer  ${s.pointer ? `(${s.pointer.x}, ${s.pointer.y})` : "—"}   frame ${s.frameMs.toFixed(2)} ms${s.paused ? "   PAUSED" : ""}${s.pattern ? "   TEST PATTERN" : ""}`,
  ];
  for (const w of plan.warnings) lines.push(`⚠ ${w.message}`);
  return lines;
}
