/**
 * Easing functions map normalized time `t ∈ [0, 1]` to normalized progress.
 * Every easing satisfies `f(0) = 0` and `f(1) = 1`; in between it may leave
 * [0, 1] (back and elastic overshoot on purpose).
 *
 * Only the "in" shape of each family is written by hand. The "out" and
 * "inOut" shapes are derived with two combinators:
 *
 *   out(f)(t)   = 1 - f(1 - t)          // rotate the curve 180°
 *   inOut(f)(t) = first half f, second half out(f), each squashed into half
 *
 * That keeps the families symmetric by construction and is why a bug in one
 * "in" curve shows up in all three variants (which the tests check for).
 */
export type Easing = (t: number) => number;

export const linear: Easing = (t) => t;

/** Mirrors an "ease-in" curve into the matching "ease-out" curve. */
export function easeOut(easeIn: Easing): Easing {
  return (t) => 1 - easeIn(1 - t);
}

/** Runs `easeIn` over the first half and its mirror over the second half. */
export function easeInOut(easeIn: Easing): Easing {
  return (t) => (t < 0.5 ? easeIn(2 * t) / 2 : 1 - easeIn(2 - 2 * t) / 2);
}

/** Plays an easing backwards in time, from 1 down to 0: `reverse(f)(t) = f(1 - t)`. */
export function reverse(easing: Easing): Easing {
  return (t) => easing(1 - t);
}

/** `t^n`; n = 2 is quad, 3 cubic, 4 quart, 5 quint. */
export function power(exponent: number): Easing {
  if (!(exponent > 0) || !Number.isFinite(exponent)) {
    throw new RangeError(`power exponent must be a positive finite number, got ${exponent}`);
  }
  return (t) => t ** exponent;
}

const sineIn: Easing = (t) => 1 - Math.cos((t * Math.PI) / 2);
// 2^(10(t-1)) is 1/1024 at t = 0, not 0, so pin the endpoint explicitly.
const expoIn: Easing = (t) => (t <= 0 ? 0 : 2 ** (10 * t - 10));
const circIn: Easing = (t) => 1 - Math.sqrt(1 - t * t);

/**
 * Pulls back before moving forward. `overshoot` is Robert Penner's `s`
 * constant; 1.70158 gives the classic 10% overshoot.
 */
export function back(overshoot = 1.70158): Easing {
  if (!Number.isFinite(overshoot)) throw new RangeError(`back overshoot must be finite, got ${overshoot}`);
  return (t) => t * t * ((overshoot + 1) * t - overshoot);
}

/**
 * A decaying sine wave: the value winds up like a spring before snapping in.
 * `amplitude` (≥ 1) scales the swing, `period` is the wave length as a
 * fraction of the tween.
 */
export function elastic(amplitude = 1, period = 0.3): Easing {
  if (!(amplitude >= 1)) throw new RangeError(`elastic amplitude must be >= 1, got ${amplitude}`);
  if (!(period > 0)) throw new RangeError(`elastic period must be > 0, got ${period}`);
  // Phase shift so the curve passes through exactly 0 at t = 0.
  const phase = (period / (2 * Math.PI)) * Math.asin(1 / amplitude);
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const decay = amplitude * 2 ** (10 * (t - 1));
    return -decay * Math.sin(((t - 1 - phase) * 2 * Math.PI) / period);
  };
}

/**
 * A ball dropped onto the floor: four parabolic arcs, each lower than the
 * last. Written as the "out" shape because that is how the motion reads.
 */
const bounceOut: Easing = (t) => {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
// Mirroring is its own inverse, so mirroring the out curve gives the in curve.
const bounceIn: Easing = easeOut(bounceOut);

/**
 * CSS `cubic-bezier(x1, y1, x2, y2)`. The curve is parametric in `s`, so to
 * evaluate it at time `t` we first solve `x(s) = t` for `s`: a few Newton
 * steps (fast, quadratic convergence), falling back to bisection where the
 * slope is too flat for Newton to be safe. `x(s)` is monotonic because the
 * x control points are clamped to [0, 1], so the root is unique.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  for (const [name, v] of [["x1", x1], ["y1", y1], ["x2", x2], ["y2", y2]] as const) {
    if (!Number.isFinite(v)) throw new RangeError(`cubicBezier ${name} must be finite, got ${v}`);
  }
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1) {
    throw new RangeError(`cubicBezier x control points must be in [0, 1], got ${x1}, ${x2}`);
  }
  // Bernstein form rewritten as a·s³ + b·s² + c·s for each axis.
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  const EPSILON = 1e-7;

  const solveS = (t: number): number => {
    let s = t;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(s) - t;
      if (Math.abs(err) < EPSILON) return s;
      const slope = slopeX(s);
      if (Math.abs(slope) < 1e-6) break;
      s -= err / slope;
    }
    let lo = 0;
    let hi = 1;
    s = t;
    for (let i = 0; i < 40 && hi - lo > EPSILON; i++) {
      if (sampleX(s) < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return s;
  };

  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return sampleY(solveS(t));
  };
}

/**
 * Holds the value in `count` discrete jumps, like CSS `steps(n, jump-end)`.
 * Games use it for sprite-frame flips, ticking counters, and "choppy" retro
 * motion layered on a smooth tween.
 */
export function steps(count: number): Easing {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`steps count must be a positive integer, got ${count}`);
  return (t) => (t >= 1 ? 1 : Math.floor(t * count) / count);
}

/**
 * Forces the endpoints to exactly 0 and 1. Curves like `1 - cos(π/2)` land
 * on 0.9999999999999999, and a tween that ends one ulp short of its target
 * breaks `x === target` checks in game code.
 */
function pinEnds(easing: Easing): Easing {
  return (t) => (t <= 0 ? 0 : t >= 1 ? 1 : easing(t));
}

/** Builds the `in / out / inOut` trio for one hand-written "in" curve. */
function family(easeIn: Easing): { in: Easing; out: Easing; inOut: Easing } {
  return { in: pinEnds(easeIn), out: pinEnds(easeOut(easeIn)), inOut: pinEnds(easeInOut(easeIn)) };
}

const quad = family(power(2));
const cubic = family(power(3));
const quart = family(power(4));
const quint = family(power(5));
const sine = family(sineIn);
const expo = family(expoIn);
const circ = family(circIn);
const backF = family(back());
const elasticF = family(elastic());
const bounce = { in: pinEnds(bounceIn), out: pinEnds(bounceOut), inOut: pinEnds(easeInOut(bounceIn)) };

/**
 * Every named easing, keyed the way designers say them ("cubicOut").
 * Lookups by string let data files and editors pick curves by name.
 */
export const easings = {
  linear,
  quadIn: quad.in, quadOut: quad.out, quadInOut: quad.inOut,
  cubicIn: cubic.in, cubicOut: cubic.out, cubicInOut: cubic.inOut,
  quartIn: quart.in, quartOut: quart.out, quartInOut: quart.inOut,
  quintIn: quint.in, quintOut: quint.out, quintInOut: quint.inOut,
  sineIn: sine.in, sineOut: sine.out, sineInOut: sine.inOut,
  expoIn: expo.in, expoOut: expo.out, expoInOut: expo.inOut,
  circIn: circ.in, circOut: circ.out, circInOut: circ.inOut,
  backIn: backF.in, backOut: backF.out, backInOut: backF.inOut,
  elasticIn: elasticF.in, elasticOut: elasticF.out, elasticInOut: elasticF.inOut,
  bounceIn: bounce.in, bounceOut: bounce.out, bounceInOut: bounce.inOut,
} as const satisfies Record<string, Easing>;

export type EasingName = keyof typeof easings;

export function isEasingName(name: string): name is EasingName {
  return Object.prototype.hasOwnProperty.call(easings, name);
}

/** Resolves a name (from JSON, an editor, a URL) to its function, or throws. */
export function easingByName(name: string): Easing {
  if (!isEasingName(name)) throw new RangeError(`unknown easing "${name}"`);
  return easings[name];
}
