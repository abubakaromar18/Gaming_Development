import { describeWarning, KERNELS, type KernelName, type RenderPlan, type StyleName } from "../core";

export interface HudState {
  readonly kernel: KernelName;
  readonly style: StyleName;
  readonly threshold: number;
  readonly blobs: number;
  readonly holes: number;
  /** Area inside the surface, in square world units. */
  readonly area: number;
  readonly fps: number;
  readonly paused: boolean;
  readonly cutter: boolean;
  readonly outlines: boolean;
  readonly plan: RenderPlan;
}

/** Formats a large count as 12.3 M / 4.5 G. */
export function formatCount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} G`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} k`;
  return n.toFixed(0);
}

export const HELP = [
  "K kernel · M field mode · S style · +/− balls · [ ] threshold",
  "drag: stir (Shift: push) · A anti-ball cutter · O outlines",
  "N new seed · Space pause · H hide",
];

export function hudLines(s: HudState): string[] {
  const { plan } = s;
  const lines = [
    `kernel    ${KERNELS[s.kernel].label}`,
    `field     ${plan.mode} · ${plan.ballCount} balls${s.cutter ? " + cutter" : ""}`,
    `style     ${s.style} · threshold ${s.threshold.toFixed(2)}`,
    `shapes    ${s.blobs} blob${s.blobs === 1 ? "" : "s"}, ${s.holes} hole${s.holes === 1 ? "" : "s"} · area ${s.area.toFixed(1)} u²`,
    `cost      per-pixel ${formatCount(plan.perPixelEvals)} · splat ${formatCount(plan.splatEvals)} evals/frame`,
    `frame     ${s.fps.toFixed(0)} fps${s.paused ? " · paused" : ""}${s.outlines ? " · outlines" : ""}`,
  ];
  for (const w of plan.warnings) lines.push(`! ${describeWarning(w)}`);
  return [...lines, "", ...HELP];
}
