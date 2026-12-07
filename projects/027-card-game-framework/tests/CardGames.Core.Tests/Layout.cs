using CardGames.Core.Cards;
using CardGames.Core.Klondike;
using CardGames.Core.Piles;

namespace CardGames.Core.Tests;

/// <summary>
/// Builds Klondike positions from short strings so each test shows its position inline.
/// Cards are listed bottom to top; a leading '#' means face down. Stock cards are always
/// face down and waste/foundation cards face up, so those lists need no '#'.
/// </summary>
internal static class Layout
{
    /// <summary>Auto-moves are off unless the test passes options, so each test sees only the move it makes.</summary>
    public static readonly KlondikeOptions Manual = new() { AutoMoveSafeCards = false };

    public static KlondikeGame Game(
        string stock = "",
        string waste = "",
        string[]? foundations = null,
        string[]? tableau = null,
        int score = 0,
        KlondikeOptions? options = null) =>
        KlondikeGame.FromTable(Table(stock, waste, foundations, tableau, score), options ?? Manual);

    public static Table Table(
        string stock = "",
        string waste = "",
        string[]? foundations = null,
        string[]? tableau = null,
        int score = 0)
    {
        var table = KlondikePiles.CreateTable();
        foreach (var card in Cards(stock))
        {
            table[KlondikePiles.Stock].Push(card.Card, faceUp: false);
        }
        table[KlondikePiles.Waste].PushRange(Cards(waste));
        for (var i = 0; i < (foundations?.Length ?? 0); i++)
        {
            table[KlondikePiles.Foundations[i]].PushRange(Cards(foundations![i]));
        }
        for (var i = 0; i < (tableau?.Length ?? 0); i++)
        {
            table[KlondikePiles.Tableau[i]].PushRange(Cards(tableau![i]));
        }
        if (score != 0)
        {
            table.SetCounter(KlondikeGame.ScoreCounter, score);
        }
        return table;
    }

    /// <summary>"AC 2C … " up to and including <paramref name="top"/>: a foundation already built.</summary>
    public static string BuiltUpTo(Suit suit, Rank top) =>
        string.Join(' ', Enumerable.Range(1, (int)top).Select(r => new Card((Rank)r, suit).Code));

    public static IEnumerable<PileCard> Cards(string spec) =>
        spec.Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Select(token => new PileCard(Card.Parse(token.TrimStart('#')), !token.StartsWith('#')));

    public static string Codes(IReadOnlyPile pile) => string.Join(' ', pile);

    public static PileId T(int oneBased) => KlondikePiles.Tableau[oneBased - 1];

    public static PileId F(int oneBased) => KlondikePiles.Foundations[oneBased - 1];
}
