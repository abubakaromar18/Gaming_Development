using System.Text.Json.Nodes;
using SaveFiles.Core.Migration;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core.Tests;

public class MigrationPipelineTests
{
    private sealed class Step(int from, Action<JsonObject>? apply = null) : ISaveMigration
    {
        public int FromVersion => from;

        public string Description => $"step {from}";

        public void Apply(JsonObject document)
        {
            if (apply is null)
            {
                document[$"v{from + 1}"] = true;
            }
            else
            {
                apply(document);
            }
        }
    }

    [Fact]
    public void Runs_every_step_from_the_source_version_in_order()
    {
        var pipeline = new MigrationPipeline(4, [new Step(3), new Step(1), new Step(2)]);
        var result = pipeline.Migrate(new JsonObject(), 2);
        Assert.Equal(new[] { "step 2", "step 3" }, result.AppliedSteps);
        Assert.Null(result.Document["v2"]);
        Assert.NotNull(result.Document["v3"]);
        Assert.NotNull(result.Document["v4"]);
    }

    [Fact]
    public void A_current_save_runs_no_steps()
    {
        var result = SaveSchema.CreatePipeline().Migrate(new JsonObject(), SaveSchema.CurrentVersion);
        Assert.Empty(result.AppliedSteps);
    }

    [Fact]
    public void A_gap_in_the_chain_fails_at_construction()
    {
        var ex = Assert.Throws<ArgumentException>(() => new MigrationPipeline(4, [new Step(1), new Step(3)]));
        Assert.Contains("v2 to v3", ex.Message);
    }

    [Fact]
    public void Duplicate_steps_fail_at_construction() =>
        Assert.Contains("Two migrations", Assert.Throws<ArgumentException>(() => new MigrationPipeline(3, [new Step(1), new Step(1), new Step(2)])).Message);

    [Fact]
    public void A_step_at_or_past_the_current_version_fails_at_construction() =>
        Assert.Throws<ArgumentException>(() => new MigrationPipeline(3, [new Step(1), new Step(2), new Step(3)]));

    [Fact]
    public void Dropping_the_oldest_steps_raises_the_oldest_supported_version()
    {
        var pipeline = new MigrationPipeline(4, [new Step(2), new Step(3)]);
        Assert.Equal(2, pipeline.OldestSupportedVersion);
        Assert.Equal(SaveProblem.TooOld, Assert.Throws<SaveFileException>(() => pipeline.Migrate(new JsonObject(), 1)).Problem);
    }

    [Fact]
    public void A_save_from_a_newer_build_is_refused()
    {
        var ex = Assert.Throws<SaveFileException>(() => SaveSchema.CreatePipeline().Migrate(new JsonObject(), SaveSchema.CurrentVersion + 1));
        Assert.Equal(SaveProblem.FutureVersion, ex.Problem);
    }

    [Fact]
    public void A_throwing_step_reports_which_step_and_leaves_the_input_untouched()
    {
        var pipeline = new MigrationPipeline(3, [
            new Step(1),
            new Step(2, doc =>
            {
                doc["half-done"] = true;
                throw new InvalidOperationException("boom");
            }),
        ]);
        var input = new JsonObject { ["original"] = 1 };
        var ex = Assert.Throws<SaveFileException>(() => pipeline.Migrate(input, 1));

        Assert.Equal(SaveProblem.MigrationFailed, ex.Problem);
        Assert.Contains("v2→v3", ex.Message);
        Assert.IsType<InvalidOperationException>(ex.InnerException);
        Assert.Equal("""{"original":1}""", input.ToJsonString());
    }
}

public class MigrationStepTests
{
    private static string Run(ISaveMigration step, string json)
    {
        var document = (JsonObject)JsonNode.Parse(json)!;
        step.Apply(document);
        return document.ToJsonString();
    }

    [Fact]
    public void V1_inventory_is_stacked_in_first_seen_order_and_position_grouped()
    {
        var result = (JsonObject)JsonNode.Parse(Run(new V1StackInventory(), Golden.V1))!;
        Assert.Equal("""[{"id":"sword","count":1},{"id":"potion","count":3},{"id":"arrow","count":1}]""", result["inventory"]!.ToJsonString());
        Assert.Equal("""{"x":3.5,"y":-2}""", result["position"]!.ToJsonString());
        Assert.Null(result["x"]);
        Assert.Null(result["y"]);
    }

    [Fact]
    public void V1_result_matches_what_v2_actually_wrote()
    {
        // Key order differs (position is appended), so compare as the v2→v3 step sees it.
        var fromV1 = Run(new V2AddProgression(), Run(new V1StackInventory(), Golden.V1));
        var fromV2 = Run(new V2AddProgression(), Golden.V2);
        var a = (JsonObject)JsonNode.Parse(fromV1)!;
        var b = (JsonObject)JsonNode.Parse(fromV2)!;
        Assert.True(JsonNode.DeepEquals(a, b), $"{fromV1}\n{fromV2}");
    }

    [Fact]
    public void V2_gets_explicit_defaults_for_new_fields()
    {
        var result = (JsonObject)JsonNode.Parse(Run(new V2AddProgression(), Golden.V2))!;
        Assert.Equal("""{"name":"Ada","level":1,"xp":0}""", result["profile"]!.ToJsonString());
        Assert.Equal("""{"gold":120,"gems":0}""", result["wallet"]!.ToJsonString());
        Assert.Equal(0.0, result["playtimeSeconds"]!.GetValue<double>());
        Assert.Equal("{}", result["quests"]!.ToJsonString());
        Assert.Null(result["playerName"]);
        Assert.Null(result["gold"]);
    }

    [Fact]
    public void V3_ids_are_namespaced_and_renamed_stacks_merge()
    {
        var result = (JsonObject)JsonNode.Parse(Run(new V3NamespaceItemIds(), Golden.V3))!;
        // "potion" was renamed to "core:potion_minor" and collides with the existing "potion_minor".
        Assert.Equal("""[{"id":"core:sword","count":1},{"id":"core:potion_minor","count":7}]""", result["inventory"]!.ToJsonString());
    }

    [Fact]
    public void V3_already_namespaced_ids_are_kept()
    {
        var json = """{"inventory":[{"id":"dlc1:lantern","count":1}]}""";
        Assert.Equal(json, Run(new V3NamespaceItemIds(), json));
    }

    [Fact]
    public void V3_merged_stacks_are_clamped_to_the_stack_limit()
    {
        var json = """{"inventory":[{"id":"potion","count":600},{"id":"potion_minor","count":600}]}""";
        Assert.Equal("""{"inventory":[{"id":"core:potion_minor","count":999}]}""", Run(new V3NamespaceItemIds(), json));
    }

    [Theory]
    [InlineData("""{"gold":1,"x":0,"y":0,"inventory":["sword"]}""", "$.playerName")]
    [InlineData("""{"playerName":"A","gold":1,"x":"0","y":0,"inventory":[]}""", "$.x")]
    [InlineData("""{"playerName":"A","gold":1,"x":0,"y":0,"inventory":[7]}""", "$.inventory[0]")]
    public void Malformed_old_documents_fail_with_the_offending_path(string v1, string path)
    {
        var ex = Assert.Throws<SaveFileException>(() => SaveSchema.CreatePipeline().Migrate((JsonObject)JsonNode.Parse(v1)!, 1));
        Assert.Equal(SaveProblem.MigrationFailed, ex.Problem);
        Assert.Contains(path, ex.Message);
    }

    [Fact]
    public void The_full_chain_turns_a_v1_save_into_the_canonical_current_document()
    {
        var result = SaveSchema.CreatePipeline().Migrate((JsonObject)JsonNode.Parse(Golden.V1)!, 1);
        Assert.Equal(3, result.AppliedSteps.Count);
        var game = SaveSerializer.FromJson(result.Document);
        Assert.Equal(Golden.V1AsCurrent, Games.Canonical(game));
    }
}
