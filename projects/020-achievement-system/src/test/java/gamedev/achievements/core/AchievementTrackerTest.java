package gamedev.achievements.core;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AchievementTrackerTest {

    private static final String CATALOG = """
            first   | 5  | -      | First Blood | Defeat one.     | enemies.defeated >= 1
            hunter  | 10 | -      | Hunter      | Defeat eight.   | enemies.defeated >= 8
            golem   | 15 | -      | Golem       | Defeat a golem. | enemies.defeated.golem >= 1
            combo   | 20 | hidden | Combo       | Combo of four.  | combo.best >= 4
            fast    | 25 | -      | Fast        | Clear in 10s.   | level.fastestSeconds <= 10
            pair    | 30 | -      | Pair        | First and golem.| all first, golem
            meta    | 40 | -      | Meta        | Unlock three.   | achievements.unlocked >= 3
            """;

    private AchievementTracker tracker;
    private RecordingListener listener;

    @BeforeEach
    void setUp() throws CatalogParseException {
        tracker = newTracker(CATALOG);
        listener = new RecordingListener();
        tracker.addListener(listener);
    }

    @Test
    void unlocksExactlyOnceWhenTheThresholdIsReached() {
        kill("slime", 1);
        assertTrue(tracker.isUnlocked("first"));
        assertEquals(List.of("unlock:first"), unlocks());

        kill("slime", 1);
        assertEquals(List.of("unlock:first"), unlocks(), "already unlocked achievements stay quiet");
        assertEquals(5, tracker.totalPoints());
    }

    @Test
    void progressNotificationsAreThrottledToMilestones() {
        for (int i = 1; i <= 7; i++) {
            kill("slime", i);
        }
        // Hunter needs 8 kills; with 4 milestones it reports at 2/8, 4/8, and 6/8 only.
        List<String> hunter = listener.log.stream().filter(s -> s.contains("hunter")).toList();
        assertEquals(List.of("progress:hunter 2/8", "progress:hunter 4/8", "progress:hunter 6/8"), hunter);

        kill("slime", 8);
        // Hunter is the third unlock (after first and the hidden combo), so meta cascades right after it.
        assertEquals(List.of("unlock:first", "unlock:combo", "unlock:hunter", "unlock:meta"), unlocks());
    }

    @Test
    void progressNotificationsCanBeTurnedOff() throws CatalogParseException {
        AchievementTracker quiet = new AchievementTracker(CatalogParser.parse(CATALOG), StatRules.arena(), new TrackerConfig(0));
        RecordingListener log = new RecordingListener();
        quiet.addListener(log);
        for (int i = 1; i <= 8; i++) {
            quiet.accept(new GameEvent.EnemyDefeated("slime", 1));
        }
        assertTrue(log.log.stream().noneMatch(s -> s.startsWith("progress")), log.log.toString());
    }

    @Test
    void hiddenAchievementsSendNoProgressButStillUnlock() {
        kill("slime", 1);
        kill("slime", 2);
        kill("slime", 3);
        assertTrue(listener.log.stream().noneMatch(s -> s.contains("combo")), "no spoilers before unlocking");
        assertEquals(new Progress(3, 4), tracker.progressOf("combo"), "progress is still queryable");

        kill("slime", 4);
        assertTrue(listener.log.contains("unlock:combo"));
    }

    @Test
    void compoundAndMetaAchievementsCascadeWithinTheSameEvent() {
        kill("golem", 1); // unlocks first and golem, which completes pair, which makes three unlocks: meta.
        assertEquals(List.of("unlock:first", "unlock:golem", "unlock:pair", "unlock:meta"), unlocks());
        assertEquals(5 + 15 + 30 + 40, tracker.totalPoints());
        assertEquals(List.of("first", "golem", "pair", "meta"), tracker.unlockedIds());
    }

    @Test
    void atMostNeedsTheStatToExist() {
        assertFalse(tracker.progressOf("fast").isComplete(), "no level cleared yet must not count as 0 seconds");
        tracker.accept(new GameEvent.LevelCompleted(1, 10.4, 0));
        assertFalse(tracker.isUnlocked("fast"), "10.4s rounds up to 11s, which misses <= 10");
        tracker.accept(new GameEvent.LevelCompleted(2, 9.2, 1));
        assertTrue(tracker.isUnlocked("fast"), "9.2s rounds up to 10s, which meets <= 10");
    }

    @Test
    void listenersCanPostEventsWithoutSeeingHalfUpdatedState() {
        List<String> seen = new java.util.ArrayList<>();
        tracker.addListener(new AchievementListener() {
            @Override
            public void onUnlocked(Unlock unlock) {
                if (unlock.definition().id().equals("first")) {
                    // A reward that is itself a game event. It must run after this event finishes.
                    tracker.accept(new GameEvent.EnemyDefeated("golem", 2));
                    seen.add("golem unlocked during callback? " + tracker.isUnlocked("golem"));
                }
            }
        });
        kill("slime", 1);
        assertEquals(List.of("golem unlocked during callback? false"), seen);
        assertTrue(tracker.isUnlocked("golem"), "the queued event was processed afterwards");
        assertEquals(2, tracker.stat(StatKeys.ENEMIES_DEFEATED));
    }

    @Test
    void aThrowingListenerDoesNotStarveOthersOrCorruptState() {
        tracker.addListener(new AchievementListener() {
            @Override
            public void onUnlocked(Unlock unlock) {
                throw new IllegalStateException("platform service down");
            }
        });
        RecordingListener after = new RecordingListener();
        tracker.addListener(after);

        IllegalStateException e = assertThrows(IllegalStateException.class, () -> kill("golem", 1));
        assertEquals("platform service down", e.getMessage());
        assertEquals(3, e.getSuppressed().length, "one failure per unlock: first, golem, pair, meta");
        assertEquals(4, after.log.stream().filter(s -> s.startsWith("unlock")).count());
        assertTrue(tracker.isUnlocked("meta"));
    }

    @Test
    void snapshotAndRestoreRoundTripSilently() throws CatalogParseException {
        kill("golem", 1);
        for (int i = 0; i < 4; i++) {
            kill("slime", 1);
        }
        TrackerSnapshot snapshot = tracker.snapshot();

        AchievementTracker loaded = newTracker(CATALOG);
        RecordingListener log = new RecordingListener();
        loaded.addListener(log);
        assertEquals(List.of(), loaded.restore(snapshot));

        assertTrue(log.log.isEmpty(), "loading never re-announces old unlocks");
        assertEquals(tracker.unlockedIds(), loaded.unlockedIds());
        assertEquals(tracker.totalPoints(), loaded.totalPoints());
        assertEquals(5, loaded.stat(StatKeys.ENEMIES_DEFEATED));

        loaded.accept(new GameEvent.EnemyDefeated("slime", 1));
        loaded.accept(new GameEvent.EnemyDefeated("slime", 1));
        assertEquals(List.of("progress:hunter 6/8"), log.log,
                "the 4/8 milestone reached before saving is not sent again; the next one is");
    }

    @Test
    void restoreDropsUnknownUnlocksAndRecomputesDerivedTotals() {
        TrackerSnapshot tampered = new TrackerSnapshot(
                Map.of(StatKeys.ENEMIES_DEFEATED, 1L, StatKeys.ACHIEVEMENT_POINTS, 9999L),
                List.of("first", "removed_in_patch"));
        assertEquals(List.of("removed_in_patch"), tracker.restore(tampered));
        assertEquals(List.of("first"), tracker.unlockedIds());
        assertEquals(5, tracker.totalPoints(), "points come from the catalog, not the file");
        assertEquals(1, tracker.stat(StatKeys.ACHIEVEMENTS_UNLOCKED));
    }

    @Test
    void reconcileGrantsAchievementsThatNewCatalogEntriesMakeEarned() {
        tracker.restore(new TrackerSnapshot(
                Map.of(StatKeys.ENEMIES_DEFEATED, 20L, "enemies.defeated.golem", 2L), List.of("first")));
        tracker.reconcile();
        assertEquals(List.of("retro:hunter", "retro:golem", "retro:pair", "retro:meta"), listener.log);

        listener.log.clear();
        tracker.reconcile();
        assertTrue(listener.log.isEmpty(), "reconcile is idempotent");
    }

    @Test
    void removedListenersHearNothing() {
        tracker.removeListener(listener);
        kill("slime", 1);
        assertTrue(listener.log.isEmpty());
    }

    @Test
    void unknownIdsAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> tracker.progressOf("nope"));
        assertThrows(IllegalArgumentException.class, () -> tracker.isUnlocked("nope"));
    }

    private List<String> unlocks() {
        return listener.log.stream().filter(s -> s.startsWith("unlock")).toList();
    }

    private void kill(String kind, int combo) {
        tracker.accept(new GameEvent.EnemyDefeated(kind, combo));
    }

    private static AchievementTracker newTracker(String catalog) throws CatalogParseException {
        return new AchievementTracker(CatalogParser.parse(catalog), StatRules.arena(), TrackerConfig.defaults());
    }
}
