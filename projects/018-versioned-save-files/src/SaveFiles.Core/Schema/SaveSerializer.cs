using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace SaveFiles.Core.Schema;

/// <summary>
/// Converts <see cref="SaveGame"/> to and from the current-version JSON document and
/// enforces the schema rules. The mapping is hand-written rather than reflection-based so
/// that renaming a C# property can never silently change the file format.
/// </summary>
public static partial class SaveSerializer
{
    public const int MaxNameLength = 24;
    public const int MaxLevel = 99;
    public const int MaxStack = 999;

    private static readonly JsonSerializerOptions WriteOptions = new() { WriteIndented = false };

    /// <summary>Builds the current-version document. Key order is fixed and quests are sorted, so output is byte-stable.</summary>
    public static JsonObject ToJson(SaveGame game)
    {
        ArgumentNullException.ThrowIfNull(game);
        var inventory = new JsonArray();
        foreach (var stack in game.Inventory)
        {
            inventory.Add(new JsonObject { ["id"] = stack.Id, ["count"] = stack.Count });
        }
        var quests = new JsonObject();
        foreach (var (id, stage) in game.Quests.OrderBy(q => q.Key, StringComparer.Ordinal))
        {
            quests[id] = stage;
        }
        return new JsonObject
        {
            ["profile"] = new JsonObject
            {
                ["name"] = game.Profile.Name,
                ["level"] = game.Profile.Level,
                ["xp"] = game.Profile.Xp,
            },
            ["wallet"] = new JsonObject { ["gold"] = game.Wallet.Gold, ["gems"] = game.Wallet.Gems },
            ["position"] = new JsonObject { ["x"] = game.Position.X, ["y"] = game.Position.Y },
            ["inventory"] = inventory,
            ["playtimeSeconds"] = game.PlaytimeSeconds,
            ["quests"] = quests,
        };
    }

    public static byte[] ToUtf8(SaveGame game) => Encoding.UTF8.GetBytes(ToJson(game).ToJsonString(WriteOptions));

    /// <summary>Parses and validates a current-version document.</summary>
    /// <exception cref="SaveFileException">With <see cref="SaveProblem.InvalidData"/> on any violation.</exception>
    public static SaveGame FromJson(JsonObject root)
    {
        ArgumentNullException.ThrowIfNull(root);

        var profileNode = JsonRead.Object(root["profile"], "$.profile");
        var name = JsonRead.String(profileNode["name"], "$.profile.name");
        if (name.Length is 0 or > MaxNameLength || string.IsNullOrWhiteSpace(name))
        {
            throw JsonRead.Invalid("$.profile.name", $"must be 1-{MaxNameLength} characters and not blank");
        }
        var level = JsonRead.Integer(profileNode["level"], "$.profile.level");
        if (level is < 1 or > MaxLevel)
        {
            throw JsonRead.Invalid("$.profile.level", $"must be between 1 and {MaxLevel}");
        }
        var xp = NonNegative(profileNode["xp"], "$.profile.xp");

        var walletNode = JsonRead.Object(root["wallet"], "$.wallet");
        var wallet = new Wallet(NonNegative(walletNode["gold"], "$.wallet.gold"), NonNegative(walletNode["gems"], "$.wallet.gems"));

        var positionNode = JsonRead.Object(root["position"], "$.position");
        var position = new Position(Finite(positionNode["x"], "$.position.x"), Finite(positionNode["y"], "$.position.y"));

        var inventory = new List<ItemStack>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var items = JsonRead.Array(root["inventory"], "$.inventory");
        for (var i = 0; i < items.Count; i++)
        {
            var path = $"$.inventory[{i}]";
            var item = JsonRead.Object(items[i], path);
            var id = JsonRead.String(item["id"], path + ".id");
            if (!IsValidItemId(id))
            {
                throw JsonRead.Invalid(path + ".id", $"\"{id}\" is not a namespaced id like \"core:sword\"");
            }
            if (!seen.Add(id))
            {
                throw JsonRead.Invalid(path + ".id", $"\"{id}\" appears twice; stacks must be merged");
            }
            var count = JsonRead.Integer(item["count"], path + ".count");
            if (count is < 1 or > MaxStack)
            {
                throw JsonRead.Invalid(path + ".count", $"must be between 1 and {MaxStack}");
            }
            inventory.Add(new ItemStack(id, (int)count));
        }

        var playtime = Finite(root["playtimeSeconds"], "$.playtimeSeconds");
        if (playtime < 0)
        {
            throw JsonRead.Invalid("$.playtimeSeconds", "must not be negative");
        }

        var quests = new SortedDictionary<string, int>(StringComparer.Ordinal);
        foreach (var (id, stageNode) in JsonRead.Object(root["quests"], "$.quests"))
        {
            var stage = JsonRead.Integer(stageNode, $"$.quests.{id}");
            if (id.Length == 0 || stage is < 0 or > int.MaxValue)
            {
                throw JsonRead.Invalid($"$.quests.{id}", "needs a non-empty id and a non-negative stage");
            }
            quests[id] = (int)stage;
        }

        return new SaveGame(new PlayerProfile(name, (int)level, xp), wallet, position, inventory, playtime, quests);
    }

    /// <summary>Parses UTF-8 bytes holding a current-version document.</summary>
    public static SaveGame FromUtf8(ReadOnlySpan<byte> utf8) => FromJson(ParseObject(utf8));

    /// <summary>Parses a payload into a JSON object, mapping malformed JSON to <see cref="SaveProblem.InvalidData"/>.</summary>
    public static JsonObject ParseObject(ReadOnlySpan<byte> utf8)
    {
        try
        {
            return JsonNode.Parse(utf8) as JsonObject
                ?? throw new SaveFileException(SaveProblem.InvalidData, "Payload is not a JSON object.");
        }
        catch (JsonException ex)
        {
            throw new SaveFileException(SaveProblem.InvalidData, $"Payload is not valid JSON: {ex.Message}", ex);
        }
    }

    public static bool IsValidItemId(string id) => ItemIdPattern().IsMatch(id);

    private static long NonNegative(JsonNode? node, string path)
    {
        var value = JsonRead.Integer(node, path);
        return value >= 0 ? value : throw JsonRead.Invalid(path, "must not be negative");
    }

    private static double Finite(JsonNode? node, string path)
    {
        var value = JsonRead.Number(node, path);
        return double.IsFinite(value) ? value : throw JsonRead.Invalid(path, "must be finite");
    }

    [GeneratedRegex("^[a-z0-9_]+:[a-z0-9_.]+$", RegexOptions.CultureInvariant)]
    private static partial Regex ItemIdPattern();
}
