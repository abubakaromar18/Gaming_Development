using System.Text.Json.Nodes;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core.Migration;

/// <summary>
/// v1 → v2. v1 stored one inventory entry per item and loose coordinates:
/// <code>{"playerName":"Ada","gold":120,"x":3.5,"y":-2,"inventory":["sword","potion","potion"]}</code>
/// v2 stacks items (first-seen order kept) and groups the coordinates:
/// <code>{"playerName":"Ada","gold":120,"position":{"x":3.5,"y":-2},"inventory":[{"id":"sword","count":1},{"id":"potion","count":2}]}</code>
/// </summary>
public sealed class V1StackInventory : ISaveMigration
{
    public int FromVersion => 1;

    public string Description => "v1→v2: stack inventory, group position";

    public void Apply(JsonObject document)
    {
        var x = JsonRead.Number(document["x"], "$.x");
        var y = JsonRead.Number(document["y"], "$.y");
        document.Remove("x");
        document.Remove("y");
        document["position"] = new JsonObject { ["x"] = x, ["y"] = y };

        var stacks = new List<(string Id, int Count)>();
        var items = JsonRead.Array(document["inventory"], "$.inventory");
        for (var i = 0; i < items.Count; i++)
        {
            var id = JsonRead.String(items[i], $"$.inventory[{i}]");
            var index = stacks.FindIndex(s => s.Id == id);
            if (index < 0)
            {
                stacks.Add((id, 1));
            }
            else
            {
                stacks[index] = (id, stacks[index].Count + 1);
            }
        }

        var stacked = new JsonArray();
        foreach (var (id, count) in stacks)
        {
            stacked.Add(new JsonObject { ["id"] = id, ["count"] = count });
        }
        document["inventory"] = stacked;
    }
}

/// <summary>
/// v2 → v3. Adds progression and a second currency. Fields that did not exist get
/// explicit defaults here, so the current serializer can treat every field as required
/// and never needs "missing means zero" rules.
/// <code>playerName → profile{name, level:1, xp:0}; gold → wallet{gold, gems:0}; + playtimeSeconds:0, quests:{}</code>
/// </summary>
public sealed class V2AddProgression : ISaveMigration
{
    public int FromVersion => 2;

    public string Description => "v2→v3: profile, wallet, playtime, quests";

    public void Apply(JsonObject document)
    {
        var name = JsonRead.String(document["playerName"], "$.playerName");
        var gold = JsonRead.Integer(document["gold"], "$.gold");
        document.Remove("playerName");
        document.Remove("gold");

        document["profile"] = new JsonObject { ["name"] = name, ["level"] = 1, ["xp"] = 0 };
        document["wallet"] = new JsonObject { ["gold"] = gold, ["gems"] = 0 };
        document["playtimeSeconds"] = 0.0;
        document["quests"] = new JsonObject();
    }
}

/// <summary>
/// v3 → v4. Item ids gain a namespace ("sword" → "core:sword") so DLC and mods can add
/// items without collisions, and one item was renamed in the same patch
/// ("potion" → "core:potion_minor").
/// <para>
/// A rename can make two stacks collide (a v3 save holding both "potion" and
/// "potion_minor"). They are merged, and the merged count is clamped to the stack limit:
/// the one lossy case, chosen over producing a save the v4 rules would reject.
/// </para>
/// </summary>
public sealed class V3NamespaceItemIds : ISaveMigration
{
    public const string DefaultNamespace = "core";

    /// <summary>Renames applied in the same patch as the namespacing. Keys are v3 ids.</summary>
    public static readonly IReadOnlyDictionary<string, string> Renames = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["potion"] = "core:potion_minor",
    };

    public int FromVersion => 3;

    public string Description => "v3→v4: namespace item ids";

    public void Apply(JsonObject document)
    {
        var merged = new List<(string Id, long Count)>();
        var items = JsonRead.Array(document["inventory"], "$.inventory");
        for (var i = 0; i < items.Count; i++)
        {
            var path = $"$.inventory[{i}]";
            var item = JsonRead.Object(items[i], path);
            var oldId = JsonRead.String(item["id"], path + ".id");
            var count = JsonRead.Integer(item["count"], path + ".count");
            var newId = Upgrade(oldId);

            var index = merged.FindIndex(s => s.Id == newId);
            if (index < 0)
            {
                merged.Add((newId, count));
            }
            else
            {
                merged[index] = (newId, merged[index].Count + count);
            }
        }

        var upgraded = new JsonArray();
        foreach (var (id, count) in merged)
        {
            upgraded.Add(new JsonObject { ["id"] = id, ["count"] = Math.Min(count, SaveSerializer.MaxStack) });
        }
        document["inventory"] = upgraded;
    }

    private static string Upgrade(string id)
    {
        if (Renames.TryGetValue(id, out var renamed))
        {
            return renamed;
        }
        return id.Contains(':') ? id : $"{DefaultNamespace}:{id}";
    }
}
