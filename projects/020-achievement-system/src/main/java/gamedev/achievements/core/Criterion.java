package gamedev.achievements.core;

import java.util.List;
import java.util.Objects;
import java.util.OptionalLong;
import java.util.Set;

/**
 * The unlock condition of an achievement. Criteria are pure functions of the
 * current stats and unlocked set, and each one declares which stats it reads so
 * the tracker can index achievements by dependency.
 */
public sealed interface Criterion {

    /** Stat keys whose change could change this criterion's result. */
    Set<String> dependencies();

    Progress progress(Stats stats, Set<String> unlockedIds);

    /** "Defeat 100 enemies": the stat must reach the target. Progress counts up toward it. */
    record AtLeast(String stat, long target) implements Criterion {
        public AtLeast {
            Objects.requireNonNull(stat, "stat");
            if (target < 1) {
                throw new IllegalArgumentException("target must be >= 1, was " + target);
            }
        }

        @Override
        public Set<String> dependencies() {
            return Set.of(stat);
        }

        @Override
        public Progress progress(Stats stats, Set<String> unlockedIds) {
            return new Progress(Math.max(0, stats.getOrZero(stat)), target);
        }
    }

    /**
     * "Clear a level in 20 seconds or less": the stat must exist and be at most the
     * target. This is all-or-nothing, so progress is either 0/1 or 1/1.
     */
    record AtMost(String stat, long target) implements Criterion {
        public AtMost {
            Objects.requireNonNull(stat, "stat");
            if (target < 0) {
                throw new IllegalArgumentException("target must be >= 0, was " + target);
            }
        }

        @Override
        public Set<String> dependencies() {
            return Set.of(stat);
        }

        @Override
        public Progress progress(Stats stats, Set<String> unlockedIds) {
            OptionalLong value = stats.get(stat);
            boolean met = value.isPresent() && value.getAsLong() <= target;
            return new Progress(met ? 1 : 0, 1);
        }
    }

    /** "Unlock these specific achievements": a compound or meta achievement. */
    record AllOf(List<String> achievementIds) implements Criterion {
        public AllOf {
            achievementIds = List.copyOf(achievementIds);
            if (achievementIds.isEmpty()) {
                throw new IllegalArgumentException("AllOf needs at least one achievement id");
            }
            if (Set.copyOf(achievementIds).size() != achievementIds.size()) {
                throw new IllegalArgumentException("AllOf lists an achievement twice: " + achievementIds);
            }
        }

        @Override
        public Set<String> dependencies() {
            // Every unlock bumps this derived stat, which is the signal to re-check.
            return Set.of(StatKeys.ACHIEVEMENTS_UNLOCKED);
        }

        @Override
        public Progress progress(Stats stats, Set<String> unlockedIds) {
            long done = achievementIds.stream().filter(unlockedIds::contains).count();
            return new Progress(done, achievementIds.size());
        }
    }
}
