package gamedev.achievements.core;

/** Stat names shared by the rules, the catalog file, and the tests. */
public final class StatKeys {

    public static final String ENEMIES_DEFEATED = "enemies.defeated";
    /** Per-kind kill counters are {@code enemies.defeated.<kind>}, for example {@code enemies.defeated.slime}. */
    public static final String ENEMIES_DEFEATED_PREFIX = ENEMIES_DEFEATED + ".";
    public static final String COMBO_BEST = "combo.best";
    public static final String COINS_TOTAL = "coins.total";
    public static final String LEVELS_COMPLETED = "levels.completed";
    public static final String LEVELS_FLAWLESS = "levels.flawless";
    public static final String LEVEL_HIGHEST = "level.highest";
    public static final String LEVEL_FASTEST_SECONDS = "level.fastestSeconds";
    public static final String DEATHS = "deaths";

    /** Derived stats maintained by the tracker itself, so meta-achievements are just more thresholds. */
    public static final String ACHIEVEMENTS_UNLOCKED = "achievements.unlocked";
    public static final String ACHIEVEMENT_POINTS = "achievements.points";

    private StatKeys() {
    }

    public static String enemiesDefeatedOfKind(String kind) {
        return ENEMIES_DEFEATED_PREFIX + kind;
    }
}
