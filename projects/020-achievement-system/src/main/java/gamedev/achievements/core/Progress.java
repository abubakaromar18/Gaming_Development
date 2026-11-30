package gamedev.achievements.core;

/** How far along an achievement is, as an integer fraction such as 37 / 50. */
public record Progress(long current, long target) {

    public Progress {
        if (target < 1) {
            throw new IllegalArgumentException("target must be >= 1, was " + target);
        }
        if (current < 0) {
            throw new IllegalArgumentException("current must be >= 0, was " + current);
        }
        current = Math.min(current, target);
    }

    public boolean isComplete() {
        return current >= target;
    }

    public double fraction() {
        return (double) current / target;
    }
}
