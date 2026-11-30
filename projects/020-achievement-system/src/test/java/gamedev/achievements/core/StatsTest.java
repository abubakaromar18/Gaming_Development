package gamedev.achievements.core;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.OptionalLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class StatsTest {

    private final Stats stats = new Stats();

    @Test
    void countersAccumulateAndMarkTheirKeyDirty() {
        stats.increment("coins", 3);
        stats.increment("coins", 4);
        assertEquals(7, stats.getOrZero("coins"));
        assertEquals(List.of("coins"), List.copyOf(stats.drainDirty()));
        assertTrue(stats.drainDirty().isEmpty(), "drain clears the dirty set");
    }

    @Test
    void countersOnlyGrow() {
        assertThrows(IllegalArgumentException.class, () -> stats.increment("coins", -1));
        stats.increment("coins", 0);
        assertTrue(stats.drainDirty().isEmpty(), "a zero increment changes nothing");
    }

    @Test
    void maxAndMinKeepTheExtremeAndOnlyDirtyOnImprovement() {
        stats.recordMax("combo", 5);
        stats.recordMin("time", 30);
        stats.drainDirty();

        stats.recordMax("combo", 3);
        stats.recordMin("time", 45);
        assertTrue(stats.drainDirty().isEmpty(), "worse values are ignored");

        stats.recordMax("combo", 9);
        stats.recordMin("time", 12);
        assertEquals(9, stats.getOrZero("combo"));
        assertEquals(12, stats.getOrZero("time"));
        assertEquals(List.of("combo", "time"), List.copyOf(stats.drainDirty()));
    }

    @Test
    void missingStatsAreEmptyRatherThanZero() {
        assertEquals(OptionalLong.empty(), stats.get("never"));
        assertEquals(0, stats.getOrZero("never"));
    }

    @Test
    void restoreReplacesValuesWithoutMarkingDirty() {
        stats.increment("old", 1);
        stats.restore(Map.of("coins", 10L));
        assertEquals(Map.of("coins", 10L), stats.snapshot());
        assertTrue(stats.drainDirty().isEmpty());
    }

    @Test
    void blankKeysAreRejected() {
        assertThrows(IllegalArgumentException.class, () -> stats.increment(" ", 1));
        assertThrows(NullPointerException.class, () -> stats.recordMax(null, 1));
    }
}
