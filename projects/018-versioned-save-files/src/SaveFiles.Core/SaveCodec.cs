using SaveFiles.Core.Format;
using SaveFiles.Core.Migration;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core;

/// <summary>A save decoded into the current model, and how it got there.</summary>
public sealed record DecodedSave(SaveGame Game, int SourceVersion, IReadOnlyList<string> AppliedMigrations)
{
    public bool WasMigrated => AppliedMigrations.Count > 0;
}

/// <summary>
/// Bytes ⇄ <see cref="SaveGame"/>, with no I/O. Decoding is a pipeline of independent
/// stages, each with its own failure kind:
/// container (integrity) → JSON parse → migrations (version) → serializer (schema rules).
/// </summary>
public sealed class SaveCodec
{
    private readonly MigrationPipeline _pipeline;

    public SaveCodec(MigrationPipeline pipeline)
    {
        _pipeline = pipeline ?? throw new ArgumentNullException(nameof(pipeline));
    }

    public int CurrentVersion => _pipeline.CurrentVersion;

    /// <summary>Encodes at the current version. Throws <see cref="SaveFileException"/> if the game breaks a schema rule.</summary>
    public byte[] Encode(SaveGame game)
    {
        // Parse what we are about to write with the same rules the loader uses. A game bug
        // that produces an invalid state fails here, loudly, instead of producing a save
        // that can never be loaded.
        var document = SaveSerializer.ToJson(game);
        SaveSerializer.FromJson(document);
        return SaveContainer.Encode(_pipeline.CurrentVersion, SaveSerializer.ToUtf8(game));
    }

    /// <exception cref="SaveFileException">Describes the first stage that rejected the file.</exception>
    public DecodedSave Decode(ReadOnlySpan<byte> file)
    {
        var (schemaVersion, payload) = SaveContainer.Decode(file);

        // Check the version before parsing: a future save may not even be JSON we understand.
        _pipeline.EnsureSupported(schemaVersion);

        var document = SaveSerializer.ParseObject(payload);
        var migrated = _pipeline.Migrate(document, schemaVersion);
        var game = SaveSerializer.FromJson(migrated.Document);
        return new DecodedSave(game, schemaVersion, migrated.AppliedSteps);
    }
}
