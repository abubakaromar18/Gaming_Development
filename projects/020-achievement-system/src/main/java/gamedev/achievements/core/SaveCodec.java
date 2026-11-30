package gamedev.achievements.core;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Text save format for achievement progress. Human-readable on purpose: it is
 * easy to diff, easy to inspect in bug reports, and versioned by its header so a
 * later format can still read old saves.
 *
 * <pre>
 * achievements-save 1
 * stat coins.total 412
 * stat enemies.defeated 87
 * unlocked first_blood
 * unlocked coin_purse
 * </pre>
 */
public final class SaveCodec {

    static final String HEADER = "achievements-save";
    static final int VERSION = 1;
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_.-]+");

    private SaveCodec() {
    }

    public static String encode(TrackerSnapshot snapshot) {
        StringBuilder out = new StringBuilder();
        out.append(HEADER).append(' ').append(VERSION).append('\n');
        snapshot.stats().forEach((key, value) -> out.append("stat ").append(key).append(' ').append(value).append('\n'));
        snapshot.unlockedIds().forEach(id -> out.append("unlocked ").append(id).append('\n'));
        return out.toString();
    }

    public static TrackerSnapshot decode(String text) throws SaveFormatException {
        String[] lines = text.split("\\R");
        if (lines.length == 0 || !lines[0].strip().startsWith(HEADER + " ")) {
            throw new SaveFormatException("not an achievements save (missing '" + HEADER + "' header)");
        }
        String versionText = lines[0].strip().substring(HEADER.length() + 1).strip();
        if (!versionText.equals(Integer.toString(VERSION))) {
            throw new SaveFormatException("unsupported save version '" + versionText + "' (expected " + VERSION + ")");
        }
        Map<String, Long> stats = new HashMap<>();
        List<String> unlocked = new ArrayList<>();
        for (int i = 1; i < lines.length; i++) {
            String line = lines[i].strip();
            if (line.isEmpty()) {
                continue;
            }
            String[] parts = line.split("\\s+");
            String where = "line " + (i + 1) + ": ";
            switch (parts[0]) {
                case "stat" -> {
                    if (parts.length != 3 || !TOKEN.matcher(parts[1]).matches()) {
                        throw new SaveFormatException(where + "expected 'stat <key> <value>'");
                    }
                    try {
                        if (stats.put(parts[1], Long.parseLong(parts[2])) != null) {
                            throw new SaveFormatException(where + "duplicate stat " + parts[1]);
                        }
                    } catch (NumberFormatException e) {
                        throw new SaveFormatException(where + "stat value is not a whole number: " + parts[2]);
                    }
                }
                case "unlocked" -> {
                    if (parts.length != 2 || !TOKEN.matcher(parts[1]).matches()) {
                        throw new SaveFormatException(where + "expected 'unlocked <id>'");
                    }
                    unlocked.add(parts[1]);
                }
                default -> throw new SaveFormatException(where + "unknown record '" + parts[0] + "'");
            }
        }
        return new TrackerSnapshot(stats, unlocked);
    }
}
