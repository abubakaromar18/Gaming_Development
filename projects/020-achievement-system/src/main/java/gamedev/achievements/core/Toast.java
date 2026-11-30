package gamedev.achievements.core;

import java.util.Objects;

/** A pop-up notification, already formatted for display. */
public record Toast(Kind kind, String achievementId, String title, String body) {

    public enum Kind { UNLOCKED, PROGRESS }

    public Toast {
        Objects.requireNonNull(kind, "kind");
        Objects.requireNonNull(achievementId, "achievementId");
        Objects.requireNonNull(title, "title");
        Objects.requireNonNull(body, "body");
    }
}
