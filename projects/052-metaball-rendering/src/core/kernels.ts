/**
 * Metaball falloff kernels.
 *
 * A metaball field is the sum of one bump per ball: F(p) = Σ wᵢ · k(|p − cᵢ|², rᵢ²).
 * The visible surface is the iso-contour F(p) = threshold. How the bumps fall
 * off decides how eagerly neighbouring balls melt together and how expensive
 * the field is to evaluate.
 *
 * Every kernel here is normalised so that one isolated ball with weight 1
 * crosses a threshold of 1 exactly at distance `radius`. That makes `radius`
 * mean "how big the blob looks on its own" whichever kernel is active.
 *
 * Kernels are written in terms of squared distance so that neither the CPU
 * nor the GPU ever takes a square root per ball.
 */

export const KERNEL_NAMES = ["wyvill", "inverse-square", "gaussian"] as const;
export type KernelName = (typeof KERNEL_NAMES)[number];

/**
 * Contributions below this are treated as zero by kernels whose true support
 * is infinite. 1/64 of the default threshold keeps truncation invisible at
 * 8-bit output while bounding how far each ball reaches.
 */
export const TRUNCATION = 1 / 64;

export interface Kernel {
  readonly name: KernelName;
  readonly label: string;
  /**
   * Reach of one ball as a multiple of its radius. Beyond `supportScale · r`
   * the contribution is zero (`exactSupport`) or below TRUNCATION.
   */
  readonly supportScale: number;
  readonly exactSupport: boolean;
  /** Contribution of a weight-1 ball at squared distance d2, for radius² r2. */
  value(d2: number, r2: number): number;
  /**
   * Derivative of `value` with respect to d2. Because ∂d2/∂p = 2(p − c), the
   * spatial gradient of one ball is 2(p − c) · dValue(d2, r2).
   */
  dValue(d2: number, r2: number): number;
}

/**
 * Wyvill "soft object" polynomial, k = S · (1 − d²/R²)³ with R = 2r.
 * Compact support and no square root or exp, which is why it is the usual
 * choice in games: each ball only touches pixels within 2r of its centre.
 * S rescales so that k(r) = 1: (1 − 1/4)³ = 27/64.
 */
export const WYVILL_REACH = 2;
export const WYVILL_SCALE = 64 / 27;

const wyvill: Kernel = {
  name: "wyvill",
  label: "Wyvill (1 − d²/R²)³",
  supportScale: WYVILL_REACH,
  exactSupport: true,
  value(d2, r2) {
    const q = 1 - d2 / (WYVILL_REACH * WYVILL_REACH * r2);
    return q > 0 ? WYVILL_SCALE * q * q * q : 0;
  },
  dValue(d2, r2) {
    const R2 = WYVILL_REACH * WYVILL_REACH * r2;
    const q = 1 - d2 / R2;
    return q > 0 ? (-3 * WYVILL_SCALE * q * q) / R2 : 0;
  },
};

/**
 * Blinn-style inverse square, k = r²/d². The classic "electric charge" field:
 * blobs attract each other from far away and bridges form early, but every
 * ball reaches the whole screen, so per-pixel cost is O(balls).
 * The centre is clamped at d² = INVERSE_SQUARE_CORE · r² (value 100) so the
 * singularity never reaches the GPU as an infinity.
 */
export const INVERSE_SQUARE_CORE = 0.01;

const inverseSquare: Kernel = {
  name: "inverse-square",
  label: "inverse square r²/d²",
  supportScale: Math.sqrt(1 / TRUNCATION),
  exactSupport: false,
  value(d2, r2) {
    return r2 / Math.max(d2, INVERSE_SQUARE_CORE * r2);
  },
  dValue(d2, r2) {
    return d2 < INVERSE_SQUARE_CORE * r2 ? 0 : -r2 / (d2 * d2);
  },
};

/**
 * Gaussian, k = exp(A · (1 − d²/r²)). Smooth everywhere and the most "liquid"
 * look, at the cost of an exp per ball per pixel. Its tail is truncated where
 * the value drops below TRUNCATION: d²/r² = 1 + ln(1/TRUNCATION)/A.
 */
export const GAUSSIAN_SHARPNESS = 1.5;

const gaussian: Kernel = {
  name: "gaussian",
  label: "Gaussian exp(A(1 − d²/r²))",
  supportScale: Math.sqrt(1 + Math.log(1 / TRUNCATION) / GAUSSIAN_SHARPNESS),
  exactSupport: false,
  value(d2, r2) {
    return Math.exp(GAUSSIAN_SHARPNESS * (1 - d2 / r2));
  },
  dValue(d2, r2) {
    return (-GAUSSIAN_SHARPNESS / r2) * Math.exp(GAUSSIAN_SHARPNESS * (1 - d2 / r2));
  },
};

export const KERNELS: Readonly<Record<KernelName, Kernel>> = {
  wyvill,
  "inverse-square": inverseSquare,
  gaussian,
};

export function isKernelName(name: string): name is KernelName {
  return (KERNEL_NAMES as readonly string[]).includes(name);
}
