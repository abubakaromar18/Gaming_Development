/**
 * High score persisted in localStorage. Storage can be unavailable (private
 * windows, blocked site data), so every access is guarded and a failure just
 * means the best score lasts for this page load only.
 */
import { memoryHighScoreStore, type HighScoreStore } from "../systems/score";

export function localStorageStore(key: string): HighScoreStore {
  const fallback = memoryHighScoreStore();
  return {
    load() {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        const value = raw === null || raw === undefined ? NaN : Number(raw);
        return Number.isFinite(value) ? value : fallback.load();
      } catch {
        return fallback.load();
      }
    },
    save(score) {
      fallback.save(score);
      try {
        globalThis.localStorage?.setItem(key, String(score));
      } catch {
        // Storage refused the write; the in-memory fallback still has it.
      }
    },
  };
}
