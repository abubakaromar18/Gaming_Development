using System.Text.Json.Nodes;

namespace SaveFiles.Core.Migration;

/// <summary>The upgraded document and the steps that produced it.</summary>
public sealed record MigrationResult(JsonObject Document, int SourceVersion, IReadOnlyList<string> AppliedSteps);

/// <summary>
/// Chains single-step migrations so a save from any supported version reaches the current
/// one: v1 → v2 → v3 → v4. Writing N one-step migrations instead of N² direct ones means
/// adding version 5 costs exactly one new class.
/// <para>
/// The chain is validated when the pipeline is built (fail fast at startup, not when a
/// player loads an old save): every step must be unique and the steps must cover every
/// version from the oldest supported one up to the current one with no gap.
/// </para>
/// </summary>
public sealed class MigrationPipeline
{
    private readonly ISaveMigration[] _steps;

    public MigrationPipeline(int currentVersion, IEnumerable<ISaveMigration> migrations)
    {
        ArgumentNullException.ThrowIfNull(migrations);
        if (currentVersion < 1)
        {
            throw new ArgumentOutOfRangeException(nameof(currentVersion), currentVersion, "Versions start at 1.");
        }

        var byVersion = new SortedDictionary<int, ISaveMigration>();
        foreach (var migration in migrations)
        {
            if (migration.FromVersion < 1 || migration.FromVersion >= currentVersion)
            {
                throw new ArgumentException($"Migration from v{migration.FromVersion} is outside 1..{currentVersion - 1}.", nameof(migrations));
            }
            if (!byVersion.TryAdd(migration.FromVersion, migration))
            {
                throw new ArgumentException($"Two migrations start at v{migration.FromVersion}.", nameof(migrations));
            }
        }

        OldestSupportedVersion = byVersion.Count == 0 ? currentVersion : byVersion.Keys.First();
        for (var v = OldestSupportedVersion; v < currentVersion; v++)
        {
            if (!byVersion.ContainsKey(v))
            {
                throw new ArgumentException($"No migration from v{v} to v{v + 1}: the chain has a gap.", nameof(migrations));
            }
        }

        CurrentVersion = currentVersion;
        _steps = byVersion.Values.ToArray();
    }

    public int CurrentVersion { get; }

    public int OldestSupportedVersion { get; }

    /// <summary>Throws unless a save at <paramref name="version"/> can be upgraded by this pipeline.</summary>
    /// <exception cref="SaveFileException">FutureVersion or TooOld.</exception>
    public void EnsureSupported(int version)
    {
        if (version > CurrentVersion)
        {
            throw new SaveFileException(SaveProblem.FutureVersion,
                $"Save is schema v{version}, newer than this build (v{CurrentVersion}). Update the game to load it.");
        }
        if (version < OldestSupportedVersion)
        {
            throw new SaveFileException(SaveProblem.TooOld,
                $"Save is schema v{version}; this build reads v{OldestSupportedVersion} and newer.");
        }
    }

    /// <summary>
    /// Upgrades a copy of <paramref name="document"/> from <paramref name="fromVersion"/> to
    /// <see cref="CurrentVersion"/>. The input is never modified, so a failed migration
    /// leaves nothing half-converted.
    /// </summary>
    /// <exception cref="SaveFileException">FutureVersion, TooOld or MigrationFailed.</exception>
    public MigrationResult Migrate(JsonObject document, int fromVersion)
    {
        ArgumentNullException.ThrowIfNull(document);
        EnsureSupported(fromVersion);

        var working = (JsonObject)document.DeepClone();
        var applied = new List<string>();
        foreach (var step in _steps.Where(s => s.FromVersion >= fromVersion))
        {
            try
            {
                step.Apply(working);
            }
            catch (Exception ex) when (ex is not OutOfMemoryException)
            {
                throw new SaveFileException(SaveProblem.MigrationFailed,
                    $"Migration v{step.FromVersion}→v{step.FromVersion + 1} failed: {ex.Message}", ex);
            }
            applied.Add(step.Description);
        }
        return new MigrationResult(working, fromVersion, applied);
    }
}
