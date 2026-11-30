package gamedev.achievements.core;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * The validated, immutable set of achievement definitions, plus a reverse index
 * from stat key to the achievements that read it.
 *
 * <p>Validation happens once, at load time: duplicate ids, references to unknown
 * achievements, and compound achievements that depend on themselves are all
 * rejected here, so the tracker never has to handle a broken catalog.
 */
public final class AchievementCatalog {

    private final Map<String, AchievementDefinition> byId;
    private final Map<String, List<AchievementDefinition>> byDependency;

    public AchievementCatalog(Collection<AchievementDefinition> definitions) {
        Map<String, AchievementDefinition> ids = new LinkedHashMap<>();
        for (AchievementDefinition def : definitions) {
            if (ids.putIfAbsent(def.id(), def) != null) {
                throw new IllegalArgumentException("duplicate achievement id: " + def.id());
            }
        }
        this.byId = ids;
        validateReferences();
        rejectCycles();

        Map<String, List<AchievementDefinition>> index = new HashMap<>();
        for (AchievementDefinition def : byId.values()) {
            for (String key : def.criterion().dependencies()) {
                index.computeIfAbsent(key, k -> new ArrayList<>()).add(def);
            }
        }
        index.replaceAll((key, list) -> List.copyOf(list));
        this.byDependency = index;
    }

    /** Every definition, in file order. */
    public List<AchievementDefinition> all() {
        return List.copyOf(byId.values());
    }

    public Optional<AchievementDefinition> find(String id) {
        return Optional.ofNullable(byId.get(id));
    }

    public boolean contains(String id) {
        return byId.containsKey(id);
    }

    public int size() {
        return byId.size();
    }

    /** Achievements that read any of {@code statKeys}, in catalog order and without duplicates. */
    public List<AchievementDefinition> dependentsOf(Set<String> statKeys) {
        Set<AchievementDefinition> result = new LinkedHashSet<>();
        for (String key : statKeys) {
            result.addAll(byDependency.getOrDefault(key, List.of()));
        }
        List<AchievementDefinition> ordered = new ArrayList<>(byId.values());
        ordered.retainAll(result);
        return ordered;
    }

    private void validateReferences() {
        for (AchievementDefinition def : byId.values()) {
            if (def.criterion() instanceof Criterion.AllOf all) {
                for (String ref : all.achievementIds()) {
                    if (!byId.containsKey(ref)) {
                        throw new IllegalArgumentException(def.id() + " requires unknown achievement " + ref);
                    }
                }
            }
        }
    }

    /** Depth-first search over AllOf edges; a back edge means an achievement can never unlock. */
    private void rejectCycles() {
        Set<String> done = new HashSet<>();
        for (String id : byId.keySet()) {
            visit(id, new LinkedHashSet<>(), done);
        }
    }

    private void visit(String id, LinkedHashSet<String> path, Set<String> done) {
        if (done.contains(id)) {
            return;
        }
        if (!path.add(id)) {
            List<String> cycle = new ArrayList<>(path);
            cycle = cycle.subList(cycle.indexOf(id), cycle.size());
            throw new IllegalArgumentException("achievement requirement cycle: " + String.join(" -> ", cycle) + " -> " + id);
        }
        if (byId.get(id).criterion() instanceof Criterion.AllOf all) {
            for (String ref : all.achievementIds()) {
                visit(ref, path, done);
            }
        }
        path.remove(id);
        done.add(id);
    }
}
