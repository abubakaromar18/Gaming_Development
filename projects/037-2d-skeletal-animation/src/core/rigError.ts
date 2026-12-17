/** A problem in authored rig data, tagged with where in the data it is. */
export class RigError extends Error {
  constructor(
    readonly path: string,
    problem: string,
  ) {
    super(`${path}: ${problem}`);
    this.name = "RigError";
  }
}
