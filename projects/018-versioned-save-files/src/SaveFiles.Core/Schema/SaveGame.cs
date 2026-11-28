namespace SaveFiles.Core.Schema;

/// <summary>
/// The in-memory save model at the current schema version. Only this shape exists in code;
/// older shapes exist only as JSON that migrations rewrite into this one. That keeps the
/// game free of "if (version &lt; 3)" branches.
/// </summary>
public sealed record SaveGame(
    PlayerProfile Profile,
    Wallet Wallet,
    Position Position,
    IReadOnlyList<ItemStack> Inventory,
    double PlaytimeSeconds,
    IReadOnlyDictionary<string, int> Quests);

public sealed record PlayerProfile(string Name, int Level, long Xp);

public readonly record struct Wallet(long Gold, long Gems);

public readonly record struct Position(double X, double Y);

/// <summary>A stack of identical items. Ids are namespaced ("core:sword") since schema v4.</summary>
public sealed record ItemStack(string Id, int Count);
