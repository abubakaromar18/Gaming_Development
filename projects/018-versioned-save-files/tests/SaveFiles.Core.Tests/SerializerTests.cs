using System.Text;
using System.Text.Json.Nodes;
using SaveFiles.Core.Format;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core.Tests;

public class SaveSerializerTests
{
    private static JsonObject Doc(SaveGame game) => SaveSerializer.ToJson(game);

    private static SaveFileException Reject(Action<JsonObject> edit)
    {
        var doc = Doc(Games.Sample());
        edit(doc);
        var ex = Assert.Throws<SaveFileException>(() => SaveSerializer.FromJson(doc));
        Assert.Equal(SaveProblem.InvalidData, ex.Problem);
        return ex;
    }

    [Fact]
    public void Round_trips_every_field()
    {
        var game = Games.Sample();
        var back = SaveSerializer.FromUtf8(SaveSerializer.ToUtf8(game));
        Assert.Equal(game.Profile, back.Profile);
        Assert.Equal(game.Wallet, back.Wallet);
        Assert.Equal(game.Position, back.Position);
        Assert.Equal(game.Inventory, back.Inventory);
        Assert.Equal(game.PlaytimeSeconds, back.PlaytimeSeconds);
        Assert.Equal(game.Quests.ToArray(), back.Quests.ToArray());
    }

    [Fact]
    public void Output_is_byte_stable_regardless_of_quest_insertion_order()
    {
        var a = Games.Sample() with { Quests = new Dictionary<string, int> { ["b"] = 1, ["a"] = 2 } };
        var b = Games.Sample() with { Quests = new Dictionary<string, int> { ["a"] = 2, ["b"] = 1 } };
        Assert.Equal(SaveSerializer.ToUtf8(a), SaveSerializer.ToUtf8(b));
    }

    [Fact]
    public void Doubles_survive_the_round_trip_exactly()
    {
        var game = Games.Sample() with { Position = new Position(0.1 + 0.2, -1e-300), PlaytimeSeconds = Math.PI * 1e6 };
        var back = SaveSerializer.FromUtf8(SaveSerializer.ToUtf8(game));
        Assert.Equal(game.Position, back.Position);
        Assert.Equal(game.PlaytimeSeconds, back.PlaytimeSeconds);
    }

    [Fact]
    public void Missing_field_names_its_path() =>
        Assert.Contains("$.wallet", Reject(d => d.Remove("wallet")).Message);

    [Fact]
    public void Wrong_type_names_its_path() =>
        Assert.Contains("$.wallet.gold: expected an integer", Reject(d => d["wallet"]!["gold"] = "lots").Message);

    [Fact]
    public void Fractional_integer_is_rejected() =>
        Assert.Contains("$.profile.xp", Reject(d => d["profile"]!["xp"] = 1.5).Message);

    [Fact]
    public void Negative_currency_is_rejected() =>
        Assert.Contains("must not be negative", Reject(d => d["wallet"]!["gems"] = -1).Message);

    [Theory]
    [InlineData(0)]
    [InlineData(100)]
    public void Level_out_of_range_is_rejected(int level) =>
        Assert.Contains("$.profile.level", Reject(d => d["profile"]!["level"] = level).Message);

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("AVeryLongPlayerNameIndeed!")]
    public void Bad_names_are_rejected(string name) =>
        Assert.Contains("$.profile.name", Reject(d => d["profile"]!["name"] = name).Message);

    [Theory]
    [InlineData("sword")]
    [InlineData("Core:Sword")]
    [InlineData("core:")]
    public void Un_namespaced_item_ids_are_rejected(string id) =>
        Assert.Contains("$.inventory[0].id", Reject(d => d["inventory"]![0]!["id"] = id).Message);

    [Fact]
    public void Duplicate_stacks_are_rejected() =>
        Assert.Contains("appears twice", Reject(d => d["inventory"]![1]!["id"] = "core:sword").Message);

    [Theory]
    [InlineData(0)]
    [InlineData(1000)]
    public void Stack_counts_out_of_range_are_rejected(int count) =>
        Assert.Contains("$.inventory[1].count", Reject(d => d["inventory"]![1]!["count"] = count).Message);

    [Fact]
    public void Negative_quest_stage_is_rejected() =>
        Assert.Contains("$.quests.core:slime_hunt", Reject(d => d["quests"]!["core:slime_hunt"] = -1).Message);

    [Fact]
    public void Malformed_json_is_invalid_data_not_a_crash()
    {
        var ex = Assert.Throws<SaveFileException>(() => SaveSerializer.FromUtf8("{\"profile\":"u8));
        Assert.Equal(SaveProblem.InvalidData, ex.Problem);
        Assert.Equal(SaveProblem.InvalidData, Assert.Throws<SaveFileException>(() => SaveSerializer.FromUtf8("[1,2]"u8)).Problem);
    }
}

public class SaveCodecTests
{
    [Fact]
    public void Current_save_decodes_without_migration()
    {
        var codec = Services.Codec();
        var decoded = codec.Decode(codec.Encode(Games.Sample()));
        Assert.False(decoded.WasMigrated);
        Assert.Equal(SaveSchema.CurrentVersion, decoded.SourceVersion);
        Assert.Equal(Games.Canonical(Games.Sample()), Games.Canonical(decoded.Game));
    }

    [Theory]
    [InlineData(1, Golden.V1, 3)]
    [InlineData(2, Golden.V2, 2)]
    [InlineData(3, Golden.V3, 1)]
    public void Every_released_version_still_loads(int version, string json, int steps)
    {
        var decoded = Services.Codec().Decode(Golden.File(version, json));
        Assert.Equal(version, decoded.SourceVersion);
        Assert.Equal(steps, decoded.AppliedMigrations.Count);
        Assert.Equal("Ada", decoded.Game.Profile.Name);
        Assert.Equal(120, decoded.Game.Wallet.Gold);
        Assert.All(decoded.Game.Inventory, s => Assert.True(SaveSerializer.IsValidItemId(s.Id)));
    }

    [Fact]
    public void V1_and_V2_saves_of_the_same_game_decode_identically()
    {
        var codec = Services.Codec();
        Assert.Equal(Games.Canonical(codec.Decode(Golden.File(1, Golden.V1)).Game),
                     Games.Canonical(codec.Decode(Golden.File(2, Golden.V2)).Game));
    }

    [Fact]
    public void A_future_version_is_refused_before_its_payload_is_parsed()
    {
        // Not JSON at all: a newer build may have switched to a binary payload.
        var file = SaveContainer.Encode(SaveSchema.CurrentVersion + 1, [0xFF, 0x00, 0x13]);
        Assert.Equal(SaveProblem.FutureVersion, Assert.Throws<SaveFileException>(() => Services.Codec().Decode(file)).Problem);
    }

    [Fact]
    public void A_migrated_document_that_breaks_current_rules_is_invalid_data()
    {
        var v2 = """{"playerName":"","gold":1,"position":{"x":0,"y":0},"inventory":[]}""";
        Assert.Equal(SaveProblem.InvalidData, Assert.Throws<SaveFileException>(() => Services.Codec().Decode(Golden.File(2, v2))).Problem);
    }

    [Fact]
    public void Encode_refuses_to_write_a_game_that_could_never_be_loaded()
    {
        var bad = Games.Sample() with { Wallet = new Wallet(-5, 0) };
        Assert.Equal(SaveProblem.InvalidData, Assert.Throws<SaveFileException>(() => Services.Codec().Encode(bad)).Problem);
    }

    [Fact]
    public void Payload_is_readable_json()
    {
        var (_, payload) = SaveContainer.Decode(Services.Codec().Encode(Games.Sample()));
        Assert.Contains("\"name\":\"Ada\"", Encoding.UTF8.GetString(payload));
    }
}
