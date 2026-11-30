package gamedev.achievements.core;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ToastQueueTest {

    private final ToastQueue queue = new ToastQueue(2.0, 4);

    @Test
    void showsOneToastAtATimeForTheConfiguredDuration() {
        queue.push(unlock("a"));
        queue.push(unlock("b"));

        queue.update(0.0);
        assertEquals("a", currentId());
        queue.update(1.75);
        assertEquals("a", currentId());
        queue.update(0.25);
        assertEquals("b", currentId());
        queue.update(2.0);
        assertTrue(queue.isIdle());
    }

    @Test
    void leftoverTimeCarriesIntoTheNextToast() {
        queue.push(unlock("a"));
        queue.push(unlock("b"));
        queue.update(3.0); // a's full 2s, plus 1s of b
        assertEquals("b", currentId());
        assertEquals(0.5, queue.currentAge(), 1e-9);
    }

    @Test
    void timelineIsIndependentOfFrameRate() {
        assertEquals(timeline(1.0 / 60), timeline(1.0 / 20));
    }

    @Test
    void unlocksJumpAheadOfWaitingProgress() {
        queue.push(progress("x"));
        queue.push(progress("y"));
        queue.push(unlock("a"));
        queue.push(unlock("b"));
        assertEquals(List.of("U:a", "U:b", "P:x", "P:y"), waitingIds());
    }

    @Test
    void newerProgressReplacesWaitingProgressForTheSameAchievement() {
        queue.push(new Toast(Toast.Kind.PROGRESS, "x", "X", "25%"));
        queue.push(progress("y"));
        queue.push(new Toast(Toast.Kind.PROGRESS, "x", "X", "50%"));
        assertEquals(List.of("P:x", "P:y"), waitingIds());
        assertEquals("50%", queue.waiting().getFirst().body());
    }

    @Test
    void anUnlockDropsItsOwnWaitingProgress() {
        queue.push(progress("x"));
        queue.push(unlock("x"));
        assertEquals(List.of("U:x"), waitingIds());
    }

    @Test
    void overflowDiscardsTheOldestProgressButNeverAnUnlock() {
        queue.push(progress("p1"));
        queue.push(progress("p2"));
        queue.push(unlock("u1"));
        queue.push(unlock("u2"));
        queue.push(unlock("u3")); // 5 > capacity 4: p1 goes
        assertEquals(List.of("U:u1", "U:u2", "U:u3", "P:p2"), waitingIds());

        queue.push(unlock("u4"));
        queue.push(unlock("u5")); // p2 goes, then only unlocks remain and are all kept
        assertEquals(List.of("U:u1", "U:u2", "U:u3", "U:u4", "U:u5"), waitingIds());
    }

    @Test
    void rejectsInvalidConfigurationAndTime() {
        assertThrows(IllegalArgumentException.class, () -> new ToastQueue(0, 4));
        assertThrows(IllegalArgumentException.class, () -> new ToastQueue(1, 0));
        assertThrows(IllegalArgumentException.class, () -> queue.update(-0.1));
        assertThrows(IllegalArgumentException.class, () -> queue.update(Double.NaN));
    }

    @Test
    void notifierFormatsTrackerCallbacksAsToasts() {
        ToastNotifier notifier = new ToastNotifier(queue);
        AchievementDefinition def = new AchievementDefinition(
                "hunter", "Hunter", "Defeat eight.", 10, false, new Criterion.AtLeast("enemies.defeated", 8));
        notifier.onProgress(def, new Progress(4, 8));
        notifier.onUnlocked(new Unlock(def, true));
        List<Toast> waiting = queue.waiting();
        assertEquals(1, waiting.size(), "the unlock replaced the pending progress toast");
        assertEquals("Defeat eight.  +10 pts  (earned from saved progress)", waiting.getFirst().body());
    }

    /** Which toast is on screen at each whole second, for 8 seconds, at a given frame length. */
    private static List<String> timeline(double dt) {
        ToastQueue q = new ToastQueue(1.5, 8);
        for (String id : List.of("a", "b", "c", "d")) {
            q.push(unlock(id));
        }
        List<String> seen = new ArrayList<>();
        double time = 0;
        double nextSample = 0.25;
        while (time < 8) {
            q.update(dt);
            time += dt;
            if (time >= nextSample - 1e-9) {
                seen.add(q.current().map(Toast::achievementId).orElse("-"));
                nextSample += 1;
            }
        }
        return seen;
    }

    private String currentId() {
        return queue.current().map(Toast::achievementId).orElse("-");
    }

    private List<String> waitingIds() {
        return queue.waiting().stream()
                .map(t -> (t.kind() == Toast.Kind.UNLOCKED ? "U:" : "P:") + t.achievementId())
                .toList();
    }

    private static Toast unlock(String id) {
        return new Toast(Toast.Kind.UNLOCKED, id, id.toUpperCase(), "unlocked");
    }

    private static Toast progress(String id) {
        return new Toast(Toast.Kind.PROGRESS, id, id.toUpperCase(), "progress");
    }
}
