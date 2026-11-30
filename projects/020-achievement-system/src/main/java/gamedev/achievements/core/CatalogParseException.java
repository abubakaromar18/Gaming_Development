package gamedev.achievements.core;

/** A catalog file is malformed. The message names the line so designers can fix it quickly. */
public final class CatalogParseException extends Exception {

    private static final long serialVersionUID = 1L;

    private final int lineNumber;

    public CatalogParseException(int lineNumber, String message) {
        super(lineNumber > 0 ? "line " + lineNumber + ": " + message : message);
        this.lineNumber = lineNumber;
    }

    /** 1-based line of the problem, or 0 when the error concerns the catalog as a whole. */
    public int lineNumber() {
        return lineNumber;
    }
}
