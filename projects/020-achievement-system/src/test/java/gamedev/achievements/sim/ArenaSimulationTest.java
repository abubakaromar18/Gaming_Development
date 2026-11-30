package gamedev.achievements.sim;

import gamedev.achievements.core.AchievementTracker;
import gamedev.achievements.core.CatalogParser;
import gamedev.achievements.core.GameEvent;
import gamedev.achievements.core.StatRules;
import gamedev.achievements.core.TrackerConfig;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;
import java.util.random.RandomGenerator;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ArenaSimulationTest {

    private static final double STEP = 0.125; // exact in binary, so timer arithmetic has no drift

    /** No hazards, every swing hits: a fully predictable arena. */
    private static final ArenaConfig PERFECT = new ArenaConfig(0.5, 1.0, 0.6, 0.0, 0.0, 2, 4);

    @Test
    void killsChainIntoCombosAndClearTheLevel() {
        List<GameEvent> events = new ArrayList<>();
        ArenaSimulation arena = new ArenaSimulation(PERFECT, new FixedRandom(0.5, 0), events::add);

        run(arena, 2.0); // four swings at 0.5s intervals

        List<Integer> combos = events.stream()
                .filter(GameEvent.EnemyDefeated.class::isInstance)
                .map(e -> ((GameEvent.EnemyDefeated) e).comboCount())
                .toList();
        assertEquals(List.of(1, 2, 3, 4), combos);
        GameEvent last = events.getLast();
        GameEvent.LevelCompleted cleared = assertInstanceOf(GameEvent.LevelCompleted.class, last);
        assertEquals(1, cleared.level());
        assertEquals(2.0, cleared.seconds(), 1e-6);
        assertEquals(0, cleared.damageTaken());
        assertEquals(2, arena.level());
        assertEquals(0, arena.kills(), "the next level starts fresh");
    }

    @Test
    void killsFurtherApartThanTheComboWindowNeverChain() {
        ArenaConfig slowSwings = new ArenaConfig(1.0, 1.0, 0.6, 0.0, 0.0, 2, 100);
        List<GameEvent> events = new ArrayList<>();
        ArenaSimulation arena = new ArenaSimulation(slowSwings, new FixedRandom(0.5, 0), events::add);

        run(arena, 5.0); // swings land at 1s, 2s, ... 5s

        List<Integer> combos = events.stream()
                .filter(GameEvent.EnemyDefeated.class::isInstance)
                .map(e -> ((GameEvent.EnemyDefeated) e).comboCount())
                .toList();
        assertEquals(List.of(1, 1, 1, 1, 1), combos);
    }

    @Test
    void dyingRestartsTheLevelAtFullHealth() {
        ArenaConfig deadly = new ArenaConfig(0.5, 1.0, 0.6, 100.0, 0.0, 2, 50);
        List<GameEvent> events = new ArrayList<>();
        ArenaSimulation arena = new ArenaSimulation(deadly, new FixedRandom(0.0, 0), events::add);

        arena.update(STEP);
        assertEquals(1, arena.health());
        arena.update(STEP);
        assertEquals(List.of(new GameEvent.PlayerDied(1)), events);
        assertEquals(2, arena.health());
        assertEquals(1, arena.level());
    }

    @Test
    void sameSeedProducesTheSameRun() {
        assertEquals(record(42), record(42));
        assertFalse(record(42).equals(record(43)), "different seeds should differ");
    }

    @Test
    void endToEndRunUnlocksAchievementsDeterministically() throws Exception {
        assertEquals(unlocksFor(7), unlocksFor(7));
        List<String> unlocks = unlocksFor(7);
        assertTrue(unlocks.contains("first_blood"), unlocks.toString());
        assertTrue(unlocks.size() >= 5, "three minutes of play should earn several achievements: " + unlocks);
    }

    @Test
    void rejectsInvalidTimeAndConfig() {
        ArenaSimulation arena = new ArenaSimulation(PERFECT, new FixedRandom(0.5, 0), e -> { });
        assertThrows(IllegalArgumentException.class, () -> arena.update(0));
        assertThrows(IllegalArgumentException.class, () -> arena.update(Double.POSITIVE_INFINITY));
        assertThrows(IllegalArgumentException.class, () -> new ArenaConfig(0.5, 1.5, 0.6, 0, 0, 2, 4));
        assertThrows(IllegalArgumentException.class, () -> new ArenaConfig(0.5, 1.0, 0.6, 0, 0, 0, 4));
    }

    private static List<GameEvent> record(long seed) {
        List<GameEvent> events = new ArrayList<>();
        ArenaSimulation arena = new ArenaSimulation(ArenaConfig.defaults(), new SplittableRandom(seed), events::add);
        run(arena, 60);
        return events;
    }

    private static List<String> unlocksFor(long seed) throws Exception {
        String text;
        try (InputStream in = ArenaSimulationTest.class.getResourceAsStream("/achievements.txt")) {
            text = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
        AchievementTracker tracker =
                new AchievementTracker(CatalogParser.parse(text), StatRules.arena(), TrackerConfig.defaults());
        ArenaSimulation arena = new ArenaSimulation(ArenaConfig.defaults(), new SplittableRandom(seed), tracker);
        run(arena, 180);
        return tracker.unlockedIds();
    }

    private static void run(ArenaSimulation arena, double seconds) {
        int steps = (int) Math.round(seconds / STEP);
        for (int i = 0; i < steps; i++) {
            arena.update(STEP);
        }
    }

    /** Returns the same double and int forever. */
    private record FixedRandom(double d, int i) implements RandomGenerator {
        @Override
        public long nextLong() {
            return 0;
        }

        @Override
        public double nextDouble() {
            return d;
        }

        @Override
        public int nextInt(int bound) {
            return i;
        }
    }
}
