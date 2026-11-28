using System.Text;
using SaveFiles.Core.Format;

namespace SaveFiles.Cli;

/// <summary>
/// Hand-written saves in each retired schema, as an older build of the game would have
/// written them. Used by <c>savefiles legacy</c> to show migrations running on real files.
/// </summary>
internal static class LegacySamples
{
    private static readonly Dictionary<int, string> Documents = new()
    {
        [1] = """{"playerName":"Ada","gold":120,"x":3.5,"y":-2,"inventory":["sword","potion","potion","arrow"]}""",
        [2] = """{"playerName":"Ada","gold":120,"position":{"x":3.5,"y":-2},"inventory":[{"id":"sword","count":1},{"id":"potion","count":2}]}""",
        [3] = """{"profile":{"name":"Ada","level":4,"xp":1100},"wallet":{"gold":120,"gems":3},"position":{"x":3.5,"y":-2},"inventory":[{"id":"sword","count":1},{"id":"potion","count":2},{"id":"potion_minor","count":5}],"playtimeSeconds":5400.5,"quests":{"core:slime_hunt":2}}""",
    };

    public static IEnumerable<int> Versions => Documents.Keys.Order();

    /// <summary>The JSON payload of the sample for <paramref name="version"/>.</summary>
    public static byte[] Payload(int version) => Documents.TryGetValue(version, out var json)
        ? Encoding.UTF8.GetBytes(json)
        : throw new UsageException($"No legacy sample for v{version}; choose one of {string.Join(", ", Versions)}.");

    /// <summary>The sample as a complete save file, stamped with its own schema version.</summary>
    public static byte[] Encode(int version) => SaveContainer.Encode(version, Payload(version));
}
