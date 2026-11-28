namespace SaveFiles.Core;

/// <summary>Why a save file could not be used. Each value maps to a different player-facing message.</summary>
public enum SaveProblem
{
    /// <summary>The file does not exist.</summary>
    Missing,

    /// <summary>The file exists but the OS refused to read it (permissions, locked, I/O error).</summary>
    Unreadable,

    /// <summary>Truncated, wrong magic, bad length or failed checksum: the bytes are damaged.</summary>
    Corrupt,

    /// <summary>The container layout itself is a version this build does not know.</summary>
    UnsupportedFormat,

    /// <summary>Written by a newer game version. Never "migrate down": refuse and keep the file.</summary>
    FutureVersion,

    /// <summary>Older than the oldest schema this build still has migrations for.</summary>
    TooOld,

    /// <summary>A migration step threw while upgrading the document.</summary>
    MigrationFailed,

    /// <summary>The bytes are intact and current, but the data breaks a schema rule.</summary>
    InvalidData,
}

/// <summary>A save could not be decoded. <see cref="Problem"/> says which kind of failure.</summary>
public sealed class SaveFileException : Exception
{
    public SaveFileException(SaveProblem problem, string message, Exception? inner = null)
        : base(message, inner)
    {
        Problem = problem;
    }

    public SaveProblem Problem { get; }
}
