package gamedev.achievements.core;

/**
 * Translates game events into stat updates. This is the only game-specific code
 * the achievement system needs; everything downstream of stats is data-driven
 * from the catalog file.
 */
@FunctionalInterface
public interface StatRules {

    void apply(GameEvent event, Stats stats);

    /** The rules for the demo arena game. */
    static StatRules arena() {
        return (event, stats) -> {
            switch (event) {
                case GameEvent.EnemyDefeated e -> {
                    stats.increment(StatKeys.ENEMIES_DEFEATED, 1);
                    stats.increment(StatKeys.enemiesDefeatedOfKind(e.enemyKind()), 1);
                    stats.recordMax(StatKeys.COMBO_BEST, e.comboCount());
                }
                case GameEvent.CoinsCollected c -> stats.increment(StatKeys.COINS_TOTAL, c.amount());
                case GameEvent.LevelCompleted l -> {
                    stats.increment(StatKeys.LEVELS_COMPLETED, 1);
                    stats.recordMax(StatKeys.LEVEL_HIGHEST, l.level());
                    // Whole seconds, rounded up, so "under 20s" never passes on a 20.4s clear.
                    stats.recordMin(StatKeys.LEVEL_FASTEST_SECONDS, (long) Math.ceil(l.seconds()));
                    if (l.damageTaken() == 0) {
                        stats.increment(StatKeys.LEVELS_FLAWLESS, 1);
                    }
                }
                case GameEvent.PlayerDied d -> stats.increment(StatKeys.DEATHS, 1);
            }
        };
    }
}
