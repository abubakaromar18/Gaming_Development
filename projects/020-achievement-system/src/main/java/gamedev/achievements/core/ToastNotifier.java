package gamedev.achievements.core;

import java.util.Objects;

/** Adapts tracker callbacks into formatted toasts. The renderer only ever reads the queue. */
public final class ToastNotifier implements AchievementListener {

    private final ToastQueue queue;

    public ToastNotifier(ToastQueue queue) {
        this.queue = Objects.requireNonNull(queue, "queue");
    }

    @Override
    public void onProgress(AchievementDefinition definition, Progress progress) {
        String body = "%s  %d / %d".formatted(definition.description(), progress.current(), progress.target());
        queue.push(new Toast(Toast.Kind.PROGRESS, definition.id(), definition.title(), body));
    }

    @Override
    public void onUnlocked(Unlock unlock) {
        AchievementDefinition def = unlock.definition();
        String suffix = unlock.retroactive() ? "  (earned from saved progress)" : "";
        String body = "%s  +%d pts%s".formatted(def.description(), def.points(), suffix);
        queue.push(new Toast(Toast.Kind.UNLOCKED, def.id(), def.title(), body));
    }
}
