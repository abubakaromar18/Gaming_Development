package gamedev.achievements.core;

import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Everything the tracker needs to resume: raw stats and the unlock order. */
public record TrackerSnapshot(Map<String, Long> stats, List<String> unlockedIds) {

    public TrackerSnapshot {
        stats = java.util.Collections.unmodifiableMap(new TreeMap<>(stats));
        unlockedIds = List.copyOf(unlockedIds);
    }
}
