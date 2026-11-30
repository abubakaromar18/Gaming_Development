package gamedev.achievements.sim;

import gamedev.achievements.core.GameEvent;

import java.util.Objects;
import java.util.function.Consumer;
import java.util.random.RandomGenerator;

/**
 * A tiny auto-playing arena game that exists to produce realistic event traffic.
 * A hero swings at enemies on a timer, chains kills into combos, picks up coins,
 * takes random hits that grow more frequent each level, and restarts the level
 * on death.
 *
 * <p>Note what this class does <em>not</em> know: achievements. It publishes
 * {@link GameEvent}s to a sink and moves on. Swapping the sink for a no-op, a
 * logger, or the real tracker requires no change here.
 */
public final class ArenaSimulation {

    /** Enemy kinds with their spawn weights; rarer kinds give rarer achievements. */
    private static final String[] KINDS = {"slime", "bat", "golem"};
    private static final double[] WEIGHTS = {0.70, 0.25, 0.05};

    private final ArenaConfig config;
    private final RandomGenerator rng;
    private final Consumer<GameEvent> events;

    private int level = 1;
    private int health;
    private int kills;
    private int damageThisLevel;
    private int combo;
    private double comboTimer;
    private double attackTimer;
    private double levelTime;
    private double totalTime;

    public ArenaSimulation(ArenaConfig config, RandomGenerator rng, Consumer<GameEvent> events) {
        this.config = Objects.requireNonNull(config, "config");
        this.rng = Objects.requireNonNull(rng, "rng");
        this.events = Objects.requireNonNull(events, "events");
        this.health = config.maxHealth();
        this.attackTimer = config.attackInterval();
    }

    /** Advances the game by {@code dt} seconds. Call with a fixed step for reproducible runs. */
    public void update(double dt) {
        if (!(dt > 0) || Double.isInfinite(dt)) {
            throw new IllegalArgumentException("dt must be finite and > 0, was " + dt);
        }
        totalTime += dt;
        levelTime += dt;

        if (combo > 0) {
            comboTimer -= dt;
            if (comboTimer <= 0) {
                combo = 0;
            }
        }

        // Poisson-ish hazard: chance of a hit this step is rate * dt.
        double hazard = config.hazardPerSecond() * (1 + config.hazardGrowth() * (level - 1));
        if (rng.nextDouble() < hazard * dt && takeHit()) {
            return; // Died: the level restarted, nothing else happens this step.
        }

        attackTimer -= dt;
        while (attackTimer <= 0) {
            attackTimer += config.attackInterval();
            if (rng.nextDouble() < config.hitChance() && defeatEnemy()) {
                return; // Level cleared on this swing.
            }
        }
    }

    /** @return true if the hit was fatal */
    private boolean takeHit() {
        health--;
        damageThisLevel++;
        combo = 0;
        if (health > 0) {
            return false;
        }
        events.accept(new GameEvent.PlayerDied(level));
        startLevel();
        return true;
    }

    /** @return true if this kill cleared the level */
    private boolean defeatEnemy() {
        combo++;
        comboTimer = config.comboWindow();
        kills++;
        events.accept(new GameEvent.EnemyDefeated(pickKind(), combo));
        int coins = rng.nextInt(4); // 0..3 coins drop
        if (coins > 0) {
            events.accept(new GameEvent.CoinsCollected(coins));
        }
        if (kills < config.enemiesPerLevel()) {
            return false;
        }
        events.accept(new GameEvent.LevelCompleted(level, levelTime, damageThisLevel));
        level++;
        startLevel();
        return true;
    }

    private String pickKind() {
        double roll = rng.nextDouble();
        double cumulative = 0;
        for (int i = 0; i < KINDS.length; i++) {
            cumulative += WEIGHTS[i];
            if (roll < cumulative) {
                return KINDS[i];
            }
        }
        return KINDS[KINDS.length - 1];
    }

    private void startLevel() {
        health = config.maxHealth();
        kills = 0;
        damageThisLevel = 0;
        combo = 0;
        comboTimer = 0;
        levelTime = 0;
        attackTimer = config.attackInterval();
    }

    public int level() {
        return level;
    }

    public int health() {
        return health;
    }

    public int kills() {
        return kills;
    }

    public int combo() {
        return combo;
    }

    public double totalTime() {
        return totalTime;
    }
}
