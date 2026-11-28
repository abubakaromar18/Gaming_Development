using SaveFiles.Core.Migration;

namespace SaveFiles.Core.Schema;

/// <summary>The single place that says which schema version is current and how to get there.</summary>
public static class SaveSchema
{
    /// <summary>Bump this together with adding one <see cref="ISaveMigration"/> from the previous version.</summary>
    public const int CurrentVersion = 4;

    public static MigrationPipeline CreatePipeline() => new(CurrentVersion, new ISaveMigration[]
    {
        new V1StackInventory(),
        new V2AddProgression(),
        new V3NamespaceItemIds(),
    });
}
