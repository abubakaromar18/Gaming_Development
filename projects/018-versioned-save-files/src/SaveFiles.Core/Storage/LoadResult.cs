namespace SaveFiles.Core.Storage;

public enum LoadStatus
{
    /// <summary>The main file was valid.</summary>
    Loaded,

    /// <summary>The main file was missing or damaged; the backup was used.</summary>
    RecoveredFromBackup,

    /// <summary>No save exists for the slot (a new game, not an error).</summary>
    NotFound,

    /// <summary>Files exist but none could be used. <see cref="LoadResult.Problems"/> says why.</summary>
    Unrecoverable,
}

/// <summary>One file the loader tried and rejected.</summary>
public sealed record FileProblem(string Path, SaveProblem Problem, string Detail);

/// <summary>
/// The outcome of loading a slot. Expected failures (missing, corrupt, too new) are values,
/// not exceptions, because the game must branch on them: start a new game, show "save from
/// a newer version", or offer to restore the backup.
/// </summary>
public sealed record LoadResult(LoadStatus Status, DecodedSave? Save, string? LoadedFrom, IReadOnlyList<FileProblem> Problems)
{
    public bool Succeeded => Save is not null;
}
