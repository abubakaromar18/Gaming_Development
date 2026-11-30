package gamedev.achievements.app;

import gamedev.achievements.core.AchievementCatalog;
import gamedev.achievements.core.AchievementDefinition;
import gamedev.achievements.core.AchievementTracker;
import gamedev.achievements.core.CatalogParseException;
import gamedev.achievements.core.CatalogParser;
import gamedev.achievements.core.Progress;
import gamedev.achievements.core.SaveCodec;
import gamedev.achievements.core.SaveFormatException;
import gamedev.achievements.core.StatKeys;
import gamedev.achievements.core.StatRules;
import gamedev.achievements.core.Toast;
import gamedev.achievements.core.ToastNotifier;
import gamedev.achievements.core.ToastQueue;
import gamedev.achievements.core.TrackerConfig;
import gamedev.achievements.sim.ArenaConfig;
import gamedev.achievements.sim.ArenaSimulation;

import java.io.IOException;
import java.io.InputStream;
import java.io.PrintStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import java.util.SplittableRandom;

/**
 * The presentation shell: wires the simulation to the tracker, steps everything
 * with a fixed timestep, and renders toasts and the achievement board as text.
 * All game and achievement rules live in the core; this file only does I/O.
 */
public final class ConsoleDemo {

    private static final double STEP = 1.0 / 30.0;
    private static final int BAR_WIDTH = 20;

    private final PrintStream out;

    private ConsoleDemo(PrintStream out) {
        this.out = out;
    }

    public static void main(String[] args) {
        DemoOptions options;
        try {
            options = DemoOptions.parse(args);
        } catch (IllegalArgumentException e) {
            System.err.println("error: " + e.getMessage());
            System.err.print(DemoOptions.USAGE);
            System.exit(2);
            return;
        }
        try {
            new ConsoleDemo(System.out).run(options);
        } catch (CatalogParseException e) {
            System.err.println("error: bad achievement catalog: " + e.getMessage());
            System.exit(1);
        } catch (SaveFormatException e) {
            System.err.println("error: unreadable save file: " + e.getMessage());
            System.exit(1);
        } catch (IOException | UncheckedIOException e) {
            System.err.println("error: " + e.getMessage());
            System.exit(1);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void run(DemoOptions options)
            throws IOException, CatalogParseException, SaveFormatException, InterruptedException {
        AchievementCatalog catalog = CatalogParser.parse(loadCatalogText(options.catalogPath()));
        AchievementTracker tracker = new AchievementTracker(catalog, StatRules.arena(), TrackerConfig.defaults());
        ToastQueue toasts = new ToastQueue(2.5, 6);
        tracker.addListener(new ToastNotifier(toasts));

        out.printf("Arena run: seed %d, %.0f simulated seconds, %d achievements in catalog%n",
                options.seed(), options.seconds(), catalog.size());

        if (options.savePath().isPresent() && Files.exists(options.savePath().get())) {
            Path save = options.savePath().get();
            List<String> dropped = tracker.restore(SaveCodec.decode(Files.readString(save)));
            out.printf("Loaded %s: %d/%d unlocked, %d points%n",
                    save, tracker.unlockedIds().size(), catalog.size(), tracker.totalPoints());
            if (!dropped.isEmpty()) {
                out.println("Ignored unlocks no longer in the catalog: " + String.join(", ", dropped));
            }
            tracker.reconcile();
        }
        out.println();

        ArenaSimulation arena = new ArenaSimulation(ArenaConfig.defaults(), new SplittableRandom(options.seed()), tracker);
        Toast shown = null;
        double time = 0;
        // Keep ticking after the run ends until the last toast has had its turn on screen.
        while (time < options.seconds() || !toasts.isIdle()) {
            if (time < options.seconds()) {
                arena.update(STEP);
            }
            toasts.update(STEP);
            time += STEP;
            Toast now = toasts.current().orElse(null);
            if (now != null && now != shown) {
                printToast(time, now);
            }
            shown = now;
            if (options.realtime()) {
                Thread.sleep((long) (STEP * 1000));
            }
        }

        out.printf("%nReached level %d. Kills %d, coins %d, deaths %d, best combo %d.%n%n",
                arena.level(), tracker.stat(StatKeys.ENEMIES_DEFEATED), tracker.stat(StatKeys.COINS_TOTAL),
                tracker.stat(StatKeys.DEATHS), tracker.stat(StatKeys.COMBO_BEST));
        printBoard(tracker);

        if (options.savePath().isPresent()) {
            Path save = options.savePath().get();
            writeAtomically(save, SaveCodec.encode(tracker.snapshot()));
            out.printf("%nSaved progress to %s. Run again with the same --save to keep going.%n", save);
        }
    }

    private void printToast(double time, Toast toast) {
        String tag = toast.kind() == Toast.Kind.UNLOCKED ? "* UNLOCKED" : "  progress";
        out.printf("[%6.1fs] %s  %-16s %s%n", time, tag, toast.title(), toast.body());
    }

    private void printBoard(AchievementTracker tracker) {
        out.printf("Achievements  %d/%d  (%d points)%n", tracker.unlockedIds().size(),
                tracker.catalog().size(), tracker.totalPoints());
        for (AchievementDefinition def : tracker.catalog().all()) {
            boolean unlocked = tracker.isUnlocked(def.id());
            if (def.hidden() && !unlocked) {
                out.printf("  [?] %-16s %s%n", "???", "Hidden achievement");
                continue;
            }
            Progress p = tracker.progressOf(def.id());
            String mark = unlocked ? "[x]" : "[ ]";
            out.printf("  %s %-16s %s %s%n", mark, def.title(), bar(p), unlocked ? "+" + def.points() + " pts" : def.description());
        }
    }

    private static String bar(Progress p) {
        int filled = (int) Math.round(p.fraction() * BAR_WIDTH);
        String counts = p.target() > 1 ? " %d/%d".formatted(p.current(), p.target()) : "";
        return "#".repeat(filled) + ".".repeat(BAR_WIDTH - filled) + String.format("%-10s", counts);
    }

    private static String loadCatalogText(Optional<Path> path) throws IOException {
        if (path.isPresent()) {
            return Files.readString(path.get());
        }
        try (InputStream in = ConsoleDemo.class.getResourceAsStream("/achievements.txt")) {
            if (in == null) {
                throw new IOException("built-in achievements.txt is missing from the classpath");
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /** Write to a temp file and move it into place, so a crash mid-save never corrupts progress. */
    private static void writeAtomically(Path target, String content) throws IOException {
        Path absolute = target.toAbsolutePath();
        Path temp = Files.createTempFile(absolute.getParent(), absolute.getFileName().toString(), ".tmp");
        try {
            Files.writeString(temp, content);
            Files.move(temp, absolute, java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
