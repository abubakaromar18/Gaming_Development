package gamedev.achievements.core;

import java.util.Objects;

/**
 * Facts the game announces. Gameplay code only ever says <em>what happened</em>;
 * it never calls into the achievement system directly. That is the Observer
 * pattern's whole point: the subject (the simulation) does not know who is
 * listening, so achievements, analytics, or audio can be added or removed
 * without touching gameplay.
 *
 * <p>The interface is sealed so every consumer can switch over it exhaustively,
 * and the compiler flags any consumer that forgets a newly added event.
 */
public sealed interface GameEvent {

    /** An enemy died. {@code comboCount} is the length of the current kill chain, including this kill. */
    record EnemyDefeated(String enemyKind, int comboCount) implements GameEvent {
        public EnemyDefeated {
            Objects.requireNonNull(enemyKind, "enemyKind");
            if (enemyKind.isBlank()) {
                throw new IllegalArgumentException("enemyKind must not be blank");
            }
            if (comboCount < 1) {
                throw new IllegalArgumentException("comboCount must be >= 1, was " + comboCount);
            }
        }
    }

    /** The player picked up coins. */
    record CoinsCollected(int amount) implements GameEvent {
        public CoinsCollected {
            if (amount < 1) {
                throw new IllegalArgumentException("amount must be >= 1, was " + amount);
            }
        }
    }

    /** A level was cleared after {@code seconds} of play, with {@code damageTaken} hits suffered. */
    record LevelCompleted(int level, double seconds, int damageTaken) implements GameEvent {
        public LevelCompleted {
            if (level < 1) {
                throw new IllegalArgumentException("level must be >= 1, was " + level);
            }
            if (!(seconds >= 0) || Double.isInfinite(seconds)) {
                throw new IllegalArgumentException("seconds must be a finite value >= 0, was " + seconds);
            }
            if (damageTaken < 0) {
                throw new IllegalArgumentException("damageTaken must be >= 0, was " + damageTaken);
            }
        }
    }

    /** The player ran out of health on {@code level}. */
    record PlayerDied(int level) implements GameEvent {
        public PlayerDied {
            if (level < 1) {
                throw new IllegalArgumentException("level must be >= 1, was " + level);
            }
        }
    }
}
