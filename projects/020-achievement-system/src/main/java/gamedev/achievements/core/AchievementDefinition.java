package gamedev.achievements.core;

import java.util.Objects;
import java.util.regex.Pattern;

/**
 * One entry of the catalog: immutable data, usually loaded from a file.
 *
 * @param hidden hidden achievements show as "???" and send no progress
 *               notifications until they unlock, so they stay a surprise
 */
public record AchievementDefinition(
        String id, String title, String description, int points, boolean hidden, Criterion criterion) {

    private static final Pattern ID = Pattern.compile("[a-z0-9][a-z0-9_.-]*");

    public AchievementDefinition {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(title, "title");
        Objects.requireNonNull(description, "description");
        Objects.requireNonNull(criterion, "criterion");
        if (!ID.matcher(id).matches()) {
            throw new IllegalArgumentException("id must be lowercase letters, digits, '_', '.', or '-': " + id);
        }
        if (title.isBlank()) {
            throw new IllegalArgumentException("title must not be blank for " + id);
        }
        if (points < 0) {
            throw new IllegalArgumentException("points must be >= 0 for " + id);
        }
    }
}
