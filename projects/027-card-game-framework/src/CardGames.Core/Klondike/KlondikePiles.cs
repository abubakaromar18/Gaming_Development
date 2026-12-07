using CardGames.Core.Piles;

namespace CardGames.Core.Klondike;

/// <summary>The thirteen piles of a Klondike table and their short names (s, w, f1–f4, t1–t7).</summary>
public static class KlondikePiles
{
    public const int FoundationCount = 4;
    public const int TableauCount = 7;

    private const string FoundationGroup = "f";
    private const string TableauGroup = "t";

    public static PileId Stock { get; } = new("stock");

    public static PileId Waste { get; } = new("waste");

    public static IReadOnlyList<PileId> Foundations { get; } =
        Enumerable.Range(0, FoundationCount).Select(i => new PileId(FoundationGroup, i)).ToArray();

    public static IReadOnlyList<PileId> Tableau { get; } =
        Enumerable.Range(0, TableauCount).Select(i => new PileId(TableauGroup, i)).ToArray();

    public static IReadOnlyList<PileId> All { get; } =
        new[] { Stock, Waste }.Concat(Foundations).Concat(Tableau).ToArray();

    public static bool IsFoundation(PileId id) => id.Group == FoundationGroup;

    public static bool IsTableau(PileId id) => id.Group == TableauGroup;

    /// <summary>An empty table with every Klondike pile.</summary>
    public static Table CreateTable() => new(All);

    /// <summary>Parses "s"/"stock", "w"/"waste", "f1".."f4", "t1".."t7", or a bare "1".."7" for a tableau column.</summary>
    public static bool TryParse(string? text, out PileId id)
    {
        id = default;
        if (string.IsNullOrWhiteSpace(text))
        {
            return false;
        }
        var t = text.Trim().ToLowerInvariant();
        switch (t)
        {
            case "s" or "stock":
                id = Stock;
                return true;
            case "w" or "waste":
                id = Waste;
                return true;
        }

        var (piles, digits) = t[0] switch
        {
            'f' => (Foundations, t[1..]),
            't' => (Tableau, t[1..]),
            _ => (Tableau, t),
        };
        if (int.TryParse(digits, out var number) && number >= 1 && number <= piles.Count)
        {
            id = piles[number - 1];
            return true;
        }
        return false;
    }
}
