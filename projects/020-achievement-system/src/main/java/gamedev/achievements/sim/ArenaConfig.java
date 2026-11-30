package gamedev.achievements.sim;

/**
 * Tuning for the auto-played arena.
 *
 * @param attackInterval     seconds between the hero's swings
 * @param hitChance          probability a swing kills its target
 * @param comboWindow        seconds after a kill during which the next kill extends the combo
 * @param hazardPerSecond    expected hits taken per second on level 1
 * @param hazardGrowth       extra hazard per level, as a fraction of the base (0.2 = +20% per level)
 * @param maxHealth          hits the hero can take before dying
 * @param enemiesPerLevel    kills needed to clear a level
 */
public record ArenaConfig(
        double attackInterval,
        double hitChance,
        double comboWindow,
        double hazardPerSecond,
        double hazardGrowth,
        int maxHealth,
        int enemiesPerLevel) {

    public ArenaConfig {
        requirePositive("attackInterval", attackInterval);
        requirePositive("comboWindow", comboWindow);
        if (!(hitChance > 0 && hitChance <= 1)) {
            throw new IllegalArgumentException("hitChance must be in (0, 1], was " + hitChance);
        }
        if (!(hazardPerSecond >= 0) || !(hazardGrowth >= 0)) {
            throw new IllegalArgumentException("hazard values must be >= 0");
        }
        if (maxHealth < 1 || enemiesPerLevel < 1) {
            throw new IllegalArgumentException("maxHealth and enemiesPerLevel must be >= 1");
        }
    }

    public static ArenaConfig defaults() {
        return new ArenaConfig(0.5, 0.8, 0.9, 0.18, 0.25, 3, 15);
    }

    private static void requirePositive(String name, double value) {
        if (!(value > 0) || Double.isInfinite(value)) {
            throw new IllegalArgumentException(name + " must be finite and > 0, was " + value);
        }
    }
}
