package gamedev.achievements.core;

import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Objects;
import java.util.OptionalLong;
import java.util.Set;
import java.util.TreeMap;

/**
 * Named integer statistics ("enemies.defeated", "combo.best", ...).
 *
 * <p>Stats are the layer between events and achievements. Events are transient;
 * stats are the durable, saveable record of what the player has done. Each write
 * marks its key <em>dirty</em>, which lets the tracker re-check only the
 * achievements that depend on keys that actually changed, instead of scanning the
 * whole catalog on every event.
 */
public final class Stats {

    private final Map<String, Long> values = new HashMap<>();
    private final Set<String> dirty = new LinkedHashSet<>();

    /** Adds {@code delta} (which must not be negative) to a counter that starts at zero. */
    public void increment(String key, long delta) {
        requireKey(key);
        if (delta < 0) {
            throw new IllegalArgumentException("counters only grow; delta was " + delta + " for " + key);
        }
        if (delta == 0) {
            return;
        }
        values.merge(key, delta, Math::addExact);
        dirty.add(key);
    }

    /** Keeps the largest value ever recorded, for "best combo"-style stats. */
    public void recordMax(String key, long value) {
        requireKey(key);
        Long current = values.get(key);
        if (current == null || value > current) {
            values.put(key, value);
            dirty.add(key);
        }
    }

    /** Keeps the smallest value ever recorded, for "fastest time"-style stats. */
    public void recordMin(String key, long value) {
        requireKey(key);
        Long current = values.get(key);
        if (current == null || value < current) {
            values.put(key, value);
            dirty.add(key);
        }
    }

    /** The stat's value, or empty if it was never recorded. */
    public OptionalLong get(String key) {
        Long value = values.get(key);
        return value == null ? OptionalLong.empty() : OptionalLong.of(value);
    }

    public long getOrZero(String key) {
        return values.getOrDefault(key, 0L);
    }

    /** A sorted, read-only copy of every stat, for saving and display. */
    public Map<String, Long> snapshot() {
        return Collections.unmodifiableMap(new TreeMap<>(values));
    }

    /** Returns the keys written since the last drain and clears the dirty set. */
    Set<String> drainDirty() {
        Set<String> drained = new LinkedHashSet<>(dirty);
        dirty.clear();
        return drained;
    }

    /** Replaces every stat, as when loading a save. Nothing is marked dirty. */
    void restore(Map<String, Long> saved) {
        values.clear();
        saved.forEach((key, value) -> values.put(requireKey(key), Objects.requireNonNull(value, key)));
        dirty.clear();
    }

    /** Overwrites a derived stat without the grow-only rule. Used to rebuild totals after a load. */
    void set(String key, long value) {
        values.put(requireKey(key), value);
        dirty.add(key);
    }

    private static String requireKey(String key) {
        Objects.requireNonNull(key, "stat key");
        if (key.isBlank()) {
            throw new IllegalArgumentException("stat key must not be blank");
        }
        return key;
    }
}
