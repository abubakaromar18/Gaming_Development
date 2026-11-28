namespace SaveFiles.Core.Storage;

/// <summary>Where and how slots are stored.</summary>
public sealed record SaveOptions
{
    public required string Directory { get; init; }

    public string Extension { get; init; } = ".sav";

    /// <summary>Keep the previous save as <c>slot.sav.bak</c> and fall back to it when the main file is damaged.</summary>
    public bool KeepBackup { get; init; } = true;

    /// <summary>Read the temp file back and decode it before swapping it in, to catch a bad write on the spot.</summary>
    public bool VerifyAfterWrite { get; init; } = true;

    /// <summary>Throws <see cref="ArgumentException"/> naming the first invalid field.</summary>
    public SaveOptions Validated()
    {
        if (string.IsNullOrWhiteSpace(Directory))
        {
            throw new ArgumentException("Directory must be set.", nameof(Directory));
        }
        if (!Extension.StartsWith('.') || Extension.Length < 2 || Extension.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
        {
            throw new ArgumentException($"Extension \"{Extension}\" must look like \".sav\".", nameof(Extension));
        }
        return this;
    }
}

/// <summary>The three files a slot can have on disk.</summary>
/// <param name="Main">The live save.</param>
/// <param name="Backup">The previous live save.</param>
/// <param name="Temp">A save in progress. Never loaded: until it is renamed to Main it may be incomplete.</param>
public sealed record SlotPaths(string Main, string Backup, string Temp);
