import type { GameConfig } from "../src/core/config";
import { DEFAULT_CONFIG } from "../src/core/config";
import { EventBus } from "../src/core/eventBus";
import type { GameEvents } from "../src/core/events";

/** A config with spawning effectively off, so tests place objects by hand. */
export const QUIET: GameConfig = { ...DEFAULT_CONFIG, baseSpawnInterval: 1e9, minSpawnInterval: 1e9 };

export interface Recorded {
  type: keyof GameEvents;
  payload: unknown;
}

/** A real bus plus a list of everything delivered on it. */
export function recordingBus(): { bus: EventBus<GameEvents>; events: Recorded[]; types: () => string[] } {
  const bus = new EventBus<GameEvents>();
  const events: Recorded[] = [];
  bus.onAny((type, payload) => events.push({ type, payload }));
  return { bus, events, types: () => events.map((e) => e.type) };
}
