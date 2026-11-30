package gamedev.achievements.core;

/**
 * An achievement just unlocked.
 *
 * @param retroactive true when the unlock came from reconciling a loaded save
 *                    against a newer catalog, rather than from live play
 */
public record Unlock(AchievementDefinition definition, boolean retroactive) {
}
