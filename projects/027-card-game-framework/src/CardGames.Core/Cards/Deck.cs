using CardGames.Core.Randomness;

namespace CardGames.Core.Cards;

/// <summary>Builds and shuffles card collections. Randomness always comes from an injected <see cref="IRandom"/>.</summary>
public static class Deck
{
    /// <summary>The 52 cards in a fixed order: suits Clubs..Spades, each Ace..King.</summary>
    public static IReadOnlyList<Card> Standard52 { get; } =
        Enum.GetValues<Suit>()
            .SelectMany(suit => Enum.GetValues<Rank>().Select(rank => new Card(rank, suit)))
            .ToArray();

    /// <summary>A fresh shuffled 52-card deck. The same seed always gives the same deal ("deal #1234").</summary>
    public static List<Card> Shuffled(IRandom rng)
    {
        var cards = Standard52.ToList();
        Shuffle(cards, rng);
        return cards;
    }

    /// <summary>
    /// Fisher–Yates: walk from the end, swapping each slot with a uniformly chosen slot at or
    /// before it. Every permutation is equally likely, provided <see cref="IRandom.NextInt"/>
    /// is unbiased, which is why the naive "swap with any slot" loop and sorting by random
    /// keys are avoided.
    /// </summary>
    public static void Shuffle<T>(IList<T> items, IRandom rng)
    {
        ArgumentNullException.ThrowIfNull(items);
        ArgumentNullException.ThrowIfNull(rng);
        for (var i = items.Count - 1; i > 0; i--)
        {
            var j = rng.NextInt(i + 1);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }
}
