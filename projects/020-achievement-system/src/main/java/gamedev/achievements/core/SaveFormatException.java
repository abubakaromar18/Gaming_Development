package gamedev.achievements.core;

/** A save file could not be read. Callers decide whether to start fresh or abort. */
public final class SaveFormatException extends Exception {

    private static final long serialVersionUID = 1L;

    public SaveFormatException(String message) {
        super(message);
    }
}
