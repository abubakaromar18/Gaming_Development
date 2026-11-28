using System.Text;
using SaveFiles.Core.Format;
using SaveFiles.Core.Game;
using SaveFiles.Core.Randomness;
using SaveFiles.Core.Schema;
using SaveFiles.Core.Storage;
using SaveFiles.Core.Tests.Doubles;

namespace SaveFiles.Core.Tests;

/// <summary>
/// Golden documents: what each released version of the game actually wrote. They are
/// frozen. If a test using them fails, the migration broke compatibility with real saves.
/// </summary>
internal static class Golden
{
    public const string V1 = """{"playerName":"Ada","gold":120,"x":3.5,"y":-2,"inventory":["sword","potion","potion","arrow","potion"]}""";

    public const string V2 = """{"playerName":"Ada","gold":120,"position":{"x":3.5,"y":-2},"inventory":[{"id":"sword","count":1},{"id":"potion","count":3},{"id":"arrow","count":1}]}""";

    public const string V3 = """{"profile":{"name":"Ada","level":4,"xp":1100},"wallet":{"gold":120,"gems":3},"position":{"x":3.5,"y":-2},"inventory":[{"id":"sword","count":1},{"id":"potion","count":2},{"id":"potion_minor","count":5}],"playtimeSeconds":5400.5,"quests":{"core:slime_hunt":2}}""";

    /// <summary>V1 after the full chain, in canonical current-version form.</summary>
    public const string V1AsCurrent = """{"profile":{"name":"Ada","level":1,"xp":0},"wallet":{"gold":120,"gems":0},"position":{"x":3.5,"y":-2},"inventory":[{"id":"core:sword","count":1},{"id":"core:potion_minor","count":3},{"id":"core:arrow","count":1}],"playtimeSeconds":0,"quests":{}}""";

    public static byte[] File(int version, string json) => SaveContainer.Encode(version, Encoding.UTF8.GetBytes(json));
}

internal static class Games
{
    public static SaveGame Sample(string name = "Ada", long gold = 250) => new(
        new PlayerProfile(name, 3, 640),
        new Wallet(gold, 2),
        new Position(12.25, -4.5),
        [new ItemStack("core:sword", 1), new ItemStack("core:potion_minor", 4)],
        321.5,
        new Dictionary<string, int> { ["core:slime_hunt"] = 1 });

    /// <summary>A game produced by actually playing, so the data has realistic variety.</summary>
    public static SaveGame Played(ulong seed, double seconds, double dt = 1.0 / 60.0)
    {
        var session = new GameSession("Hero", new Pcg32(seed));
        for (var t = 0.0; t < seconds; t += dt)
        {
            session.Update(dt);
        }
        return session.Snapshot();
    }

    /// <summary>Canonical bytes. Records holding collections don't compare by value, so tests compare these.</summary>
    public static string Canonical(SaveGame game) => Encoding.UTF8.GetString(SaveSerializer.ToUtf8(game));
}

internal static class Services
{
    public const string Dir = "saves";

    public static SaveCodec Codec() => new(SaveSchema.CreatePipeline());

    public static SaveService Over(IFileSystem fs, bool keepBackup = true, bool verify = true) =>
        new(fs, new SaveOptions { Directory = Dir, KeepBackup = keepBackup, VerifyAfterWrite = verify }, Codec());
}
