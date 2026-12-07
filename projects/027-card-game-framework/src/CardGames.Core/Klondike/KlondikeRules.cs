using CardGames.Core.Cards;
using CardGames.Core.Piles;

namespace CardGames.Core.Klondike;

/// <summary>Klondike's placement rules as pure functions of cards, so they are trivial to test in isolation.</summary>
public static class KlondikeRules
{
    /// <summary>Tableau building: descending rank, alternating colour; only a King may start an empty column.</summary>
    public static bool CanStackOnTableau(Card moving, PileCard? target) => target switch
    {
        null => moving.Rank == Rank.King,
        { FaceUp: false } => false,
        { Card: var under } => under.Color != moving.Color && (int)under.Rank == (int)moving.Rank + 1,
    };

    /// <summary>Foundation building: Ace on an empty foundation, then the same suit upward.</summary>
    public static bool CanPlaceOnFoundation(Card card, PileCard? top) => top switch
    {
        null => card.Rank == Rank.Ace,
        { Card: var under } => under.Suit == card.Suit && (int)card.Rank == (int)under.Rank + 1,
    };

    /// <summary>True when cards [start..top] are face up and form a descending, alternating-colour run.</summary>
    public static bool IsMovableRun(IReadOnlyPile pile, int start)
    {
        if (start < 0 || start >= pile.Count)
        {
            return false;
        }
        for (var i = start; i < pile.Count; i++)
        {
            if (!pile[i].FaceUp)
            {
                return false;
            }
            if (i > start && !CanStackOnTableau(pile[i].Card, pile[i - 1]))
            {
                return false;
            }
        }
        return true;
    }

    /// <summary>
    /// The usual "safe auto-play" test (used by Windows Solitaire and Aisleriot): a card may go
    /// to its foundation automatically when no tableau card could still need to be placed on
    /// it. Aces and twos are always safe. A higher card is safe once both foundations of the
    /// opposite colour hold at least rank − 1, because every card that could stack on it (an
    /// opposite-colour card one lower) can then go to a foundation instead.
    /// </summary>
    public static bool IsSafeToAutoMove(Card card, Func<Suit, int> foundationHeight)
    {
        var rank = (int)card.Rank;
        if (rank <= 2)
        {
            return true;
        }
        return Enum.GetValues<Suit>()
            .Where(suit => new Card(Rank.Ace, suit).Color != card.Color)
            .All(suit => foundationHeight(suit) >= rank - 1);
    }
}
