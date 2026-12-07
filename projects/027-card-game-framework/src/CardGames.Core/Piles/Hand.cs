using CardGames.Core.Cards;

namespace CardGames.Core.Piles;

/// <summary>
/// Cards a player holds. Unlike a <see cref="Pile"/>, a hand is private to its owner, has no
/// face-up state and is accessed anywhere (play a chosen card, sort for display), not only at
/// the top. Index 0 is the "front": the next card drawn in games like War.
/// </summary>
public sealed class Hand : IReadOnlyList<Card>
{
    private readonly List<Card> _cards = new();

    public Hand(IEnumerable<Card>? cards = null)
    {
        if (cards is not null)
        {
            _cards.AddRange(cards);
        }
    }

    public int Count => _cards.Count;

    public bool IsEmpty => _cards.Count == 0;

    public Card this[int index] => _cards[index];

    public void Add(Card card) => _cards.Add(card);

    /// <summary>Adds cards at the back, in order (how War returns won cards to a player's stack).</summary>
    public void AddRange(IEnumerable<Card> cards) => _cards.AddRange(cards);

    public bool Contains(Card card) => _cards.Contains(card);

    /// <summary>Plays a specific card. Returns false when the hand does not hold it.</summary>
    public bool Remove(Card card) => _cards.Remove(card);

    /// <summary>Takes the front card. Throws when empty: callers check <see cref="IsEmpty"/> because running out is a game rule.</summary>
    public Card TakeFirst()
    {
        if (_cards.Count == 0)
        {
            throw new InvalidOperationException("The hand is empty.");
        }
        var card = _cards[0];
        _cards.RemoveAt(0);
        return card;
    }

    /// <summary>Sorts for display: by suit then rank unless another order is given.</summary>
    public void Sort(IComparer<Card>? comparer = null) =>
        _cards.Sort(comparer ?? Comparer<Card>.Create((a, b) =>
            a.Suit != b.Suit ? a.Suit.CompareTo(b.Suit) : a.Rank.CompareTo(b.Rank)));

    public IEnumerator<Card> GetEnumerator() => _cards.GetEnumerator();

    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();

    public override string ToString() => string.Join(' ', _cards);
}
