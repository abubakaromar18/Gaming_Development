package gamedev.achievements.core;

/**
 * Tuning for the tracker.
 *
 * @param progressMilestones how many progress notifications an achievement can send
 *                           on its way to unlocking. 4 means at 25%, 50%, and 75%;
 *                           0 turns progress notifications off. Throttling matters:
 *                           "Defeat 1000 enemies" must not toast on every kill.
 */
public record TrackerConfig(int progressMilestones) {

    public TrackerConfig {
        if (progressMilestones < 0) {
            throw new IllegalArgumentException("progressMilestones must be >= 0, was " + progressMilestones);
        }
    }

    public static TrackerConfig defaults() {
        return new TrackerConfig(4);
    }
}
