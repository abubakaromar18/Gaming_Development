/**
 * localStorage adapter for the high-score port. Storage can be missing or
 * throw (private browsing, disabled cookies, quota), so every access is
 * guarded and the game falls back to an in-memory best for the session.
 */
import type { HighScoreStore } from "../game/highScores";

export class LocalHighScoreStore implements HighScoreStore {
  private best: number;

  constructor(private readonly key = "rock-breaker.best") {
    this.best = this.read();
  }

  load(): number {
    return this.best;
  }

  submit(score: number): boolean {
    if (!Number.isFinite(score) || score <= this.best) return false;
    this.best = score;
    try {
      localStorage.setItem(this.key, String(score));
    } catch {
      // Not persisted, but still the best for this session.
    }
    return true;
  }

  private read(): number {
    try {
      const value = Number(localStorage.getItem(this.key));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch {
      return 0;
    }
  }
}
