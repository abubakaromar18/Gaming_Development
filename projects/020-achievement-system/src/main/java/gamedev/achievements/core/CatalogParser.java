package gamedev.achievements.core;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads the designer-facing catalog format. One achievement per line, six
 * pipe-separated fields:
 *
 * <pre>
 * # id          | points | flags  | title       | description               | criterion
 * first_blood   | 5      | -      | First Blood | Defeat your first enemy.  | enemies.defeated >= 1
 * speed_demon   | 20     | hidden | Speed Demon | Clear a level in 20s.     | level.fastestSeconds <= 20
 * completionist | 50     | -      | Completist  | Earn the three medals.    | all a, b, c
 * </pre>
 *
 * Blank lines and lines starting with {@code #} are ignored. Keeping achievements
 * in data means designers can add or tune them without recompiling.
 */
public final class CatalogParser {

    private static final Pattern THRESHOLD = Pattern.compile("([A-Za-z0-9_.-]+)\\s*(>=|<=)\\s*(\\d+)");
    private static final Pattern ALL_OF = Pattern.compile("all\\s+(.+)");

    private CatalogParser() {
    }

    public static AchievementCatalog parse(String text) throws CatalogParseException {
        List<AchievementDefinition> definitions = new ArrayList<>();
        String[] lines = text.split("\\R", -1);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i].strip();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            definitions.add(parseLine(line, i + 1));
        }
        if (definitions.isEmpty()) {
            throw new CatalogParseException(0, "catalog defines no achievements");
        }
        try {
            return new AchievementCatalog(definitions);
        } catch (IllegalArgumentException e) {
            throw new CatalogParseException(0, e.getMessage());
        }
    }

    private static AchievementDefinition parseLine(String line, int lineNumber) throws CatalogParseException {
        String[] fields = line.split("\\|", -1);
        if (fields.length != 6) {
            throw new CatalogParseException(lineNumber, "expected 6 fields separated by '|', found " + fields.length);
        }
        String id = fields[0].strip();
        int points = parsePoints(fields[1].strip(), lineNumber);
        boolean hidden = parseFlags(fields[2].strip(), lineNumber);
        String title = fields[3].strip();
        String description = fields[4].strip();
        Criterion criterion = parseCriterion(fields[5].strip(), lineNumber);
        try {
            return new AchievementDefinition(id, title, description, points, hidden, criterion);
        } catch (IllegalArgumentException e) {
            throw new CatalogParseException(lineNumber, e.getMessage());
        }
    }

    private static int parsePoints(String raw, int lineNumber) throws CatalogParseException {
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException e) {
            throw new CatalogParseException(lineNumber, "points must be a whole number, was '" + raw + "'");
        }
    }

    private static boolean parseFlags(String raw, int lineNumber) throws CatalogParseException {
        return switch (raw) {
            case "-", "" -> false;
            case "hidden" -> true;
            default -> throw new CatalogParseException(lineNumber, "unknown flag '" + raw + "' (use '-' or 'hidden')");
        };
    }

    static Criterion parseCriterion(String raw, int lineNumber) throws CatalogParseException {
        Matcher threshold = THRESHOLD.matcher(raw);
        if (threshold.matches()) {
            String stat = threshold.group(1);
            long target;
            try {
                target = Long.parseLong(threshold.group(3));
            } catch (NumberFormatException e) {
                throw new CatalogParseException(lineNumber, "target is too large: " + threshold.group(3));
            }
            try {
                return threshold.group(2).equals(">=")
                        ? new Criterion.AtLeast(stat, target)
                        : new Criterion.AtMost(stat, target);
            } catch (IllegalArgumentException e) {
                throw new CatalogParseException(lineNumber, e.getMessage());
            }
        }
        Matcher allOf = ALL_OF.matcher(raw);
        if (allOf.matches()) {
            List<String> ids = Arrays.stream(allOf.group(1).split(",")).map(String::strip).toList();
            if (ids.stream().anyMatch(String::isEmpty)) {
                throw new CatalogParseException(lineNumber, "empty id in 'all' list: " + raw);
            }
            try {
                return new Criterion.AllOf(ids);
            } catch (IllegalArgumentException e) {
                throw new CatalogParseException(lineNumber, e.getMessage());
            }
        }
        throw new CatalogParseException(lineNumber,
                "unrecognised criterion '" + raw + "' (expected 'stat >= N', 'stat <= N', or 'all id, id')");
    }
}
