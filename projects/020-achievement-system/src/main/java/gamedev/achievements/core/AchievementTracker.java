package gamedev.achievements.core;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Queue;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * Observes game events, keeps stats, unlocks achievements, and notifies listeners.
 *
 * <p>The flow for one event is:
 * <ol>
 *   <li>{@link StatRules} turn the event into stat writes, which mark keys dirty.</li>
 *   <li>The catalog's reverse index yields only the achievements reading those keys.</li>
 *   <li>Each candidate is evaluated. An unlock bumps the derived
 *       {@code achievements.unlocked} stat, which marks <em>that</em> key dirty, so
 *       meta-achievements cascade through the same loop with no special case.</li>
 *   <li>Once state is fully updated, notifications go out in the order they happened.</li>
 * </ol>
 *
 * <p>Listeners may safely post new events from inside a callback (for example an
 * achievement that grants coins). Those events are queued and processed after the
 * current one finishes, so state is never observed half-updated.
 */
public final class AchievementTracker implements Consumer<GameEvent> {

    private final AchievementCatalog catalog;
    private final StatRules rules;
    private final TrackerConfig config;
    private final Stats stats = new Stats();
    private final Set<String> unlocked = new LinkedHashSet<>();
    private final Map<String, Integer> lastMilestone = new HashMap<>();
    private final List<AchievementListener> listeners = new CopyOnWriteArrayList<>();
    private final Queue<GameEvent> pending = new ArrayDeque<>();
    private boolean processing;

    public AchievementTracker(AchievementCatalog catalog, StatRules rules, TrackerConfig config) {
        this.catalog = Objects.requireNonNull(catalog, "catalog");
        this.rules = Objects.requireNonNull(rules, "rules");
        this.config = Objects.requireNonNull(config, "config");
    }

    public void addListener(AchievementListener listener) {
        listeners.add(Objects.requireNonNull(listener, "listener"));
    }

    public void removeListener(AchievementListener listener) {
        listeners.remove(listener);
    }

    /** Feeds one game event in. Matches {@code Consumer<GameEvent>} so it plugs straight into the game's event sink. */
    @Override
    public void accept(GameEvent event) {
        pending.add(Objects.requireNonNull(event, "event"));
        if (processing) {
            return; // A listener posted this; the outer loop will pick it up.
        }
        processing = true;
        List<RuntimeException> errors = new ArrayList<>();
        try {
            GameEvent next;
            while ((next = pending.poll()) != null) {
                rules.apply(next, stats);
                List<Consumer<AchievementListener>> notes = evaluate(catalog.dependentsOf(stats.drainDirty()), false);
                dispatch(notes, errors);
            }
        } finally {
            processing = false;
        }
        rethrow(errors);
    }

    /**
     * Unlocks anything the current stats already satisfy. Call this after
     * {@link #restore}: if a patch added "Defeat 500 enemies" and the save already
     * has 800 kills, the player should get it right away, flagged as retroactive.
     */
    public void reconcile() {
        if (processing) {
            throw new IllegalStateException("cannot reconcile while events are being processed");
        }
        stats.drainDirty();
        List<RuntimeException> errors = new ArrayList<>();
        dispatch(evaluate(catalog.all(), true), errors);
        rethrow(errors);
    }

    public boolean isUnlocked(String id) {
        requireKnown(id);
        return unlocked.contains(id);
    }

    /** Unlocked ids in the order they were earned. */
    public List<String> unlockedIds() {
        return List.copyOf(unlocked);
    }

    public Progress progressOf(String id) {
        AchievementDefinition def = requireKnown(id);
        return unlocked.contains(id)
                ? new Progress(1, 1)
                : def.criterion().progress(stats, Collections.unmodifiableSet(unlocked));
    }

    public long stat(String key) {
        return stats.getOrZero(key);
    }

    public long totalPoints() {
        return stats.getOrZero(StatKeys.ACHIEVEMENT_POINTS);
    }

    public AchievementCatalog catalog() {
        return catalog;
    }

    public TrackerSnapshot snapshot() {
        Map<String, Long> raw = new HashMap<>(stats.snapshot());
        raw.remove(StatKeys.ACHIEVEMENTS_UNLOCKED);
        raw.remove(StatKeys.ACHIEVEMENT_POINTS);
        return new TrackerSnapshot(raw, List.copyOf(unlocked));
    }

    /**
     * Loads saved state silently: no notifications fire for things earned in a
     * previous session. Unlocks for achievements no longer in the catalog are
     * dropped, and derived totals are recomputed rather than trusted from disk.
     *
     * @return the saved ids that were dropped because the catalog no longer has them
     */
    public List<String> restore(TrackerSnapshot snapshot) {
        Objects.requireNonNull(snapshot, "snapshot");
        if (processing) {
            throw new IllegalStateException("cannot restore while events are being processed");
        }
        Map<String, Long> raw = new HashMap<>(snapshot.stats());
        raw.remove(StatKeys.ACHIEVEMENTS_UNLOCKED);
        raw.remove(StatKeys.ACHIEVEMENT_POINTS);
        stats.restore(raw);

        unlocked.clear();
        List<String> dropped = new ArrayList<>();
        long points = 0;
        for (String id : snapshot.unlockedIds()) {
            var def = catalog.find(id);
            if (def.isEmpty()) {
                dropped.add(id);
            } else if (unlocked.add(id)) {
                points += def.get().points();
            }
        }
        stats.set(StatKeys.ACHIEVEMENTS_UNLOCKED, unlocked.size());
        stats.set(StatKeys.ACHIEVEMENT_POINTS, points);
        stats.drainDirty();

        lastMilestone.clear();
        for (AchievementDefinition def : catalog.all()) {
            if (!unlocked.contains(def.id())) {
                lastMilestone.put(def.id(), milestoneOf(def.criterion().progress(stats, unlocked)));
            }
        }
        return List.copyOf(dropped);
    }

    /** Evaluates candidates, cascading through any stats that unlocks themselves change. */
    private List<Consumer<AchievementListener>> evaluate(List<AchievementDefinition> initial, boolean retroactive) {
        List<Consumer<AchievementListener>> notes = new ArrayList<>();
        List<AchievementDefinition> candidates = initial;
        while (!candidates.isEmpty()) {
            for (AchievementDefinition def : candidates) {
                if (unlocked.contains(def.id())) {
                    continue;
                }
                Progress progress = def.criterion().progress(stats, Collections.unmodifiableSet(unlocked));
                if (progress.isComplete()) {
                    unlocked.add(def.id());
                    lastMilestone.remove(def.id());
                    stats.increment(StatKeys.ACHIEVEMENTS_UNLOCKED, 1);
                    stats.increment(StatKeys.ACHIEVEMENT_POINTS, def.points());
                    Unlock unlock = new Unlock(def, retroactive);
                    notes.add(listener -> listener.onUnlocked(unlock));
                } else if (crossedMilestone(def, progress) && !def.hidden() && !retroactive) {
                    notes.add(listener -> listener.onProgress(def, progress));
                }
            }
            candidates = catalog.dependentsOf(stats.drainDirty());
        }
        return notes;
    }

    private boolean crossedMilestone(AchievementDefinition def, Progress progress) {
        int milestone = milestoneOf(progress);
        int previous = lastMilestone.getOrDefault(def.id(), 0);
        if (milestone > previous) {
            lastMilestone.put(def.id(), milestone);
            return true;
        }
        return false;
    }

    /** Which milestone bucket a progress value is in: 0 .. progressMilestones - 1 while incomplete. */
    private int milestoneOf(Progress progress) {
        if (config.progressMilestones() == 0) {
            return 0;
        }
        return (int) (progress.current() * config.progressMilestones() / progress.target());
    }

    /** Every listener hears every notification even if another listener throws. */
    private void dispatch(List<Consumer<AchievementListener>> notes, List<RuntimeException> errors) {
        for (Consumer<AchievementListener> note : notes) {
            for (AchievementListener listener : listeners) {
                try {
                    note.accept(listener);
                } catch (RuntimeException e) {
                    errors.add(e);
                }
            }
        }
    }

    private static void rethrow(List<RuntimeException> errors) {
        if (errors.isEmpty()) {
            return;
        }
        RuntimeException first = errors.getFirst();
        errors.stream().skip(1).forEach(first::addSuppressed);
        throw first;
    }

    private AchievementDefinition requireKnown(String id) {
        return catalog.find(id).orElseThrow(() -> new IllegalArgumentException("unknown achievement: " + id));
    }
}
