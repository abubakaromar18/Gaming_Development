using System.Text.Json;
using System.Text.Json.Nodes;

namespace SaveFiles.Core.Schema;

/// <summary>
/// Strict accessors for a <see cref="JsonNode"/> document. Each failure names the JSON path,
/// so a bad save produces "$.wallet.gold: expected an integer" instead of a null reference
/// three calls later. Used by the serializer and by migrations, which read old shapes.
/// </summary>
public static class JsonRead
{
    public static JsonObject Object(JsonNode? node, string path) =>
        node as JsonObject ?? throw Invalid(path, "expected an object");

    public static JsonArray Array(JsonNode? node, string path) =>
        node as JsonArray ?? throw Invalid(path, "expected an array");

    public static string String(JsonNode? node, string path)
    {
        if (node is JsonValue value && value.GetValueKind() == JsonValueKind.String && value.TryGetValue(out string? text))
        {
            return text;
        }
        throw Invalid(path, "expected a string");
    }

    public static long Integer(JsonNode? node, string path)
    {
        if (node is JsonValue value && value.GetValueKind() == JsonValueKind.Number)
        {
            // Values parsed from text and values built in code (by migrations) expose
            // different CLR types, so accept any integral representation.
            if (value.TryGetValue(out long l)) return l;
            if (value.TryGetValue(out int i)) return i;
            if (value.TryGetValue(out double d) && Math.Floor(d) == d && Math.Abs(d) <= 9_007_199_254_740_992d) return (long)d;
        }
        throw Invalid(path, "expected an integer");
    }

    public static double Number(JsonNode? node, string path)
    {
        if (node is JsonValue value && value.GetValueKind() == JsonValueKind.Number)
        {
            if (value.TryGetValue(out double d)) return d;
            if (value.TryGetValue(out long l)) return l;
            if (value.TryGetValue(out int i)) return i;
        }
        throw Invalid(path, "expected a number");
    }

    /// <summary>An error for a value that has the right type but breaks a rule.</summary>
    public static SaveFileException Invalid(string path, string message) =>
        new(SaveProblem.InvalidData, $"{path}: {message}.");
}
