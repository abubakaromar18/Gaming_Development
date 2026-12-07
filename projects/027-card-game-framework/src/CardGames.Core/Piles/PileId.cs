namespace CardGames.Core.Piles;

/// <summary>
/// Names a pile on a <see cref="Table"/>: a group ("stock", "t") plus an optional zero-based
/// index for repeated piles. Games define their own ids; the framework only compares them.
/// </summary>
public readonly record struct PileId(string Group, int? Index = null)
{
    /// <summary>"stock", or "t3" for the third pile of group "t" (shown one-based).</summary>
    public override string ToString() => Index is int i ? $"{Group}{i + 1}" : Group;
}
