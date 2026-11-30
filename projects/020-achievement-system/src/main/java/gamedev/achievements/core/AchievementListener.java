package gamedev.achievements.core;

/**
 * Observer of the tracker. Presentation (toasts, sound), platform services
 * (Steam, console trophies), and analytics all plug in here without the tracker
 * knowing any of them.
 */
public interface AchievementListener {

    /** Called when a visible achievement crosses a progress milestone without unlocking. */
    default void onProgress(AchievementDefinition definition, Progress progress) {
    }

    void onUnlocked(Unlock unlock);
}
