package gamedev.achievements.core;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Shows achievement toasts one at a time, for a fixed duration each.
 *
 * <p>Unlocks can arrive in bursts (one kill can complete three achievements), and
 * stacking every pop-up on screen at once is unreadable. Shipped games queue them
 * instead, with a few rules this class implements:
 * <ul>
 *   <li><b>Unlocks jump ahead of progress.</b> An unlock is inserted before any
 *       waiting progress toast.</li>
 *   <li><b>Progress coalesces.</b> A newer progress toast for the same achievement
 *       replaces the waiting one; "50%" is stale once "75%" exists.</li>
 *   <li><b>Unlocks supersede progress.</b> When an achievement unlocks, its waiting
 *       progress toasts are dropped.</li>
 *   <li><b>Bounded backlog.</b> Past {@code capacity}, the oldest waiting progress
 *       toast is discarded. Unlock toasts are never discarded.</li>
 * </ul>
 * Time comes in through {@link #update(double)}, so behaviour is identical at any frame rate.
 */
public final class ToastQueue {

    private final double displaySeconds;
    private final int capacity;
    private final List<Toast> waiting = new ArrayList<>();
    private Toast current;
    private double shownFor;

    public ToastQueue(double displaySeconds, int capacity) {
        if (!(displaySeconds > 0) || Double.isInfinite(displaySeconds)) {
            throw new IllegalArgumentException("displaySeconds must be finite and > 0, was " + displaySeconds);
        }
        if (capacity < 1) {
            throw new IllegalArgumentException("capacity must be >= 1, was " + capacity);
        }
        this.displaySeconds = displaySeconds;
        this.capacity = capacity;
    }

    public void push(Toast toast) {
        switch (toast.kind()) {
            case PROGRESS -> pushProgress(toast);
            case UNLOCKED -> pushUnlock(toast);
        }
        enforceCapacity();
    }

    /**
     * Advances the display clock. Leftover time carries over to the next toast, so
     * one long frame that spans two toasts' lifetimes behaves like many short ones.
     */
    public void update(double dt) {
        if (!(dt >= 0) || Double.isInfinite(dt)) {
            throw new IllegalArgumentException("dt must be finite and >= 0, was " + dt);
        }
        double remaining = dt;
        while (true) {
            if (current == null) {
                if (waiting.isEmpty()) {
                    return;
                }
                current = waiting.removeFirst();
                shownFor = 0;
            }
            double left = displaySeconds - shownFor;
            if (remaining < left) {
                shownFor += remaining;
                return;
            }
            remaining -= left;
            current = null;
        }
    }

    /** The toast on screen now, if any. Call {@link #update} first; a freshly pushed toast appears on the next update. */
    public Optional<Toast> current() {
        return Optional.ofNullable(current);
    }

    /** 0 when the current toast just appeared, approaching 1 as it is about to leave. Useful for fades. */
    public double currentAge() {
        return current == null ? 0 : shownFor / displaySeconds;
    }

    public List<Toast> waiting() {
        return List.copyOf(waiting);
    }

    public boolean isIdle() {
        return current == null && waiting.isEmpty();
    }

    private void pushProgress(Toast toast) {
        for (int i = 0; i < waiting.size(); i++) {
            Toast queued = waiting.get(i);
            if (queued.kind() == Toast.Kind.PROGRESS && queued.achievementId().equals(toast.achievementId())) {
                waiting.set(i, toast);
                return;
            }
        }
        waiting.add(toast);
    }

    private void pushUnlock(Toast toast) {
        waiting.removeIf(q -> q.kind() == Toast.Kind.PROGRESS && q.achievementId().equals(toast.achievementId()));
        int firstProgress = 0;
        while (firstProgress < waiting.size() && waiting.get(firstProgress).kind() == Toast.Kind.UNLOCKED) {
            firstProgress++;
        }
        waiting.add(firstProgress, toast);
    }

    private void enforceCapacity() {
        int i = 0;
        while (waiting.size() > capacity && i < waiting.size()) {
            if (waiting.get(i).kind() == Toast.Kind.PROGRESS) {
                waiting.remove(i);
            } else {
                i++;
            }
        }
    }
}
