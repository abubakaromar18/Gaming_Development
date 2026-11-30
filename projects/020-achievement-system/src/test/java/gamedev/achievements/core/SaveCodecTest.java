package gamedev.achievements.core;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SaveCodecTest {

    @Test
    void roundTripsStatsAndUnlockOrder() throws SaveFormatException {
        TrackerSnapshot snapshot = new TrackerSnapshot(
                Map.of("coins.total", 412L, "enemies.defeated", 87L),
                List.of("first_blood", "coin_purse"));
        String text = SaveCodec.encode(snapshot);
        assertEquals("""
                achievements-save 1
                stat coins.total 412
                stat enemies.defeated 87
                unlocked first_blood
                unlocked coin_purse
                """, text);
        assertEquals(snapshot, SaveCodec.decode(text));
    }

    @Test
    void toleratesBlankLinesAndWindowsLineEndings() throws SaveFormatException {
        TrackerSnapshot snapshot = SaveCodec.decode("achievements-save 1\r\n\r\nstat deaths 3\r\nunlocked a\r\n");
        assertEquals(Map.of("deaths", 3L), snapshot.stats());
        assertEquals(List.of("a"), snapshot.unlockedIds());
    }

    @Test
    void rejectsForeignOrFutureFiles() {
        assertError("missing 'achievements-save' header", "{\"json\": true}");
        assertError("unsupported save version '2'", "achievements-save 2\n");
    }

    @Test
    void rejectsMalformedRecordsWithTheirLineNumber() {
        assertError("line 2: expected 'stat <key> <value>'", "achievements-save 1\nstat coins\n");
        assertError("line 2: stat value is not a whole number", "achievements-save 1\nstat coins lots\n");
        assertError("line 3: duplicate stat coins", "achievements-save 1\nstat coins 1\nstat coins 2\n");
        assertError("line 2: expected 'unlocked <id>'", "achievements-save 1\nunlocked\n");
        assertError("line 2: unknown record 'cheat'", "achievements-save 1\ncheat everything\n");
    }

    private static void assertError(String fragment, String text) {
        SaveFormatException e = assertThrows(SaveFormatException.class, () -> SaveCodec.decode(text));
        assertTrue(e.getMessage().contains(fragment), e.getMessage());
    }
}
