using System.Text.Json.Nodes;

namespace SaveFiles.Core.Migration;

/// <summary>
/// One upgrade step, from <see cref="FromVersion"/> to <c>FromVersion + 1</c>.
/// <para>
/// Migrations work on the JSON tree, not on C# types: the C# model only knows the current
/// shape, and keeping a class per historical version would freeze old code forever. Each
/// step is small, knows exactly two shapes, and is tested against a golden file of its
/// input version. Steps are never edited after release; a mistake is fixed by a new step.
/// </para>
/// </summary>
public interface ISaveMigration
{
    int FromVersion { get; }

    /// <summary>Human-readable summary shown in load reports, e.g. "v1→v2: stack inventory".</summary>
    string Description { get; }

    /// <summary>Rewrites <paramref name="document"/> in place. Throw to reject a malformed document.</summary>
    void Apply(JsonObject document);
}
