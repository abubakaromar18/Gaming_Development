package gamedev.achievements.core;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CatalogParserTest {

    private static final String SAMPLE = """
            # a comment line

            first | 5  | -      | First  | Do it once.  | enemies.defeated >= 1
            fast  | 20 | hidden | Fast   | Be quick.    | level.fastestSeconds <= 8
            both  | 30 | -      | Both   | Earn both.   | all first, fast
            """;

    @Test
    void parsesEveryCriterionKindAndSkipsCommentsAndBlanks() throws CatalogParseException {
        AchievementCatalog catalog = CatalogParser.parse(SAMPLE);

        assertEquals(3, catalog.size());
        AchievementDefinition first = catalog.find("first").orElseThrow();
        assertEquals("First", first.title());
        assertEquals(5, first.points());
        assertFalse(first.hidden());
        assertEquals(new Criterion.AtLeast("enemies.defeated", 1), first.criterion());

        AchievementDefinition fast = catalog.find("fast").orElseThrow();
        assertTrue(fast.hidden());
        assertEquals(new Criterion.AtMost("level.fastestSeconds", 8), fast.criterion());

        assertEquals(new Criterion.AllOf(List.of("first", "fast")), catalog.find("both").orElseThrow().criterion());
    }

    @Test
    void indexesAchievementsByTheStatsTheyRead() throws CatalogParseException {
        AchievementCatalog catalog = CatalogParser.parse(SAMPLE);
        assertEquals(List.of("first"), ids(catalog.dependentsOf(java.util.Set.of("enemies.defeated"))));
        assertEquals(List.of("both"), ids(catalog.dependentsOf(java.util.Set.of(StatKeys.ACHIEVEMENTS_UNLOCKED))));
        assertTrue(catalog.dependentsOf(java.util.Set.of("unrelated")).isEmpty());
    }

    @Test
    void errorsNameTheOffendingLine() {
        assertLineError(2, "first | 5 | - | First | Missing a field");
        assertLineError(2, "first | five | - | First | Desc | coins >= 1");
        assertLineError(2, "first | 5 | secret | First | Desc | coins >= 1");
        assertLineError(2, "first | 5 | - | First | Desc | coins > 1");
        assertLineError(2, "first | 5 | - | First | Desc | coins >= 0");
        assertLineError(2, "First! | 5 | - | First | Desc | coins >= 1");
        assertLineError(2, "first | 5 | - | First | Desc | all a, , b");
    }

    @Test
    void rejectsCatalogLevelMistakes() {
        assertCatalogError("duplicate achievement id", """
                a | 1 | - | A | x | coins >= 1
                a | 1 | - | A | x | coins >= 2
                """);
        assertCatalogError("unknown achievement ghost", """
                a | 1 | - | A | x | all ghost
                """);
        assertCatalogError("no achievements", "# only comments\n");
    }

    @Test
    void rejectsCompoundAchievementsThatCanNeverUnlock() {
        CatalogParseException e = assertThrows(CatalogParseException.class, () -> CatalogParser.parse("""
                a | 1 | - | A | x | all b
                b | 1 | - | B | x | all c
                c | 1 | - | C | x | all a
                """));
        assertTrue(e.getMessage().contains("cycle: a -> b -> c -> a"), e.getMessage());
    }

    @Test
    void theBundledCatalogIsValid() throws Exception {
        try (var in = getClass().getResourceAsStream("/achievements.txt")) {
            assertTrue(in != null, "achievements.txt is on the classpath");
            AchievementCatalog catalog = CatalogParser.parse(new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
            assertTrue(catalog.size() >= 10);
        }
    }

    private static void assertLineError(int line, String body) {
        CatalogParseException e = assertThrows(CatalogParseException.class, () -> CatalogParser.parse("# header\n" + body));
        assertEquals(line, e.lineNumber(), e.getMessage());
        assertTrue(e.getMessage().startsWith("line " + line + ":"), e.getMessage());
    }

    private static void assertCatalogError(String fragment, String text) {
        CatalogParseException e = assertThrows(CatalogParseException.class, () -> CatalogParser.parse(text));
        assertTrue(e.getMessage().contains(fragment), e.getMessage());
    }

    private static List<String> ids(List<AchievementDefinition> defs) {
        return defs.stream().map(AchievementDefinition::id).toList();
    }
}
