/** Moves `value` toward `target` by at most `maxStep`, without overshooting. */
export function approach(value: number, target: number, maxStep: number): number {
  const gap = target - value;
  return Math.abs(gap) <= maxStep ? target : value + Math.sign(gap) * maxStep;
}
