package gamedev.achievements.app;

import java.nio.file.Path;
import java.util.Optional;

/** Command-line options for the console demo. */
record DemoOptions(long seed, double seconds, Optional<Path> savePath, Optional<Path> catalogPath, boolean realtime) {

    static final String USAGE = """
            usage: ConsoleDemo [--seed N] [--seconds S] [--save FILE] [--catalog FILE] [--realtime]

              --seed N        RNG seed for the auto-played run (default 7)
              --seconds S     simulated seconds to play (default 180)
              --save FILE     load progress from FILE if it exists, and save to it afterwards
              --catalog FILE  read achievements from FILE instead of the built-in catalog
              --realtime      play at real speed instead of as fast as possible
            """;

    static DemoOptions parse(String[] args) {
        long seed = 7;
        double seconds = 180;
        Path save = null;
        Path catalog = null;
        boolean realtime = false;
        for (int i = 0; i < args.length; i++) {
            String arg = args[i];
            switch (arg) {
                case "--seed" -> seed = parseLong(arg, value(args, ++i, arg));
                case "--seconds" -> {
                    seconds = parseDouble(arg, value(args, ++i, arg));
                    if (!(seconds > 0) || seconds > 24 * 3600) {
                        throw new IllegalArgumentException("--seconds must be between 0 and 86400");
                    }
                }
                case "--save" -> save = Path.of(value(args, ++i, arg));
                case "--catalog" -> catalog = Path.of(value(args, ++i, arg));
                case "--realtime" -> realtime = true;
                default -> throw new IllegalArgumentException("unknown option: " + arg);
            }
        }
        return new DemoOptions(seed, seconds, Optional.ofNullable(save), Optional.ofNullable(catalog), realtime);
    }

    private static String value(String[] args, int index, String option) {
        if (index >= args.length) {
            throw new IllegalArgumentException(option + " needs a value");
        }
        return args[index];
    }

    private static long parseLong(String option, String raw) {
        try {
            return Long.parseLong(raw);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(option + " expects a whole number, got " + raw);
        }
    }

    private static double parseDouble(String option, String raw) {
        try {
            return Double.parseDouble(raw);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(option + " expects a number, got " + raw);
        }
    }
}
