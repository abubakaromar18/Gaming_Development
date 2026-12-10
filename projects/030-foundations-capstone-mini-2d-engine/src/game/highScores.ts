/**
 * Persistence port for the best score. The core depends on this interface;
 * the browser supplies a localStorage adapter and tests use the in-memory one.
 */
export interface HighScoreStore {
  load(): number;
  /** Records `score` if it beats the stored best. Returns true if it did. */
  submit(score: number): boolean;
}

export class MemoryHighScoreStore implements HighScoreStore {
  constructor(private best = 0) {}

  load(): number {
    return this.best;
  }

  submit(score: number): boolean {
    if (!Number.isFinite(score) || score <= this.best) return false;
    this.best = score;
    return true;
  }
}
