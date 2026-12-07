using CardGames.Core.Cards;

namespace CardGames.Core.Piles;

/// <summary>A card as it lies in a pile: the card plus which side is showing.</summary>
public readonly record struct PileCard(Card Card, bool FaceUp)
{
    /// <summary>"5H" when face up, "#5H" when face down (the form used in fingerprints and test layouts).</summary>
    public override string ToString() => FaceUp ? Card.Code : "#" + Card.Code;
}

/// <summary>What renderers, rules and hints may see of a pile. Index 0 is the bottom card.</summary>
public interface IReadOnlyPile : IReadOnlyList<PileCard>
{
    PileId Id { get; }

    bool IsEmpty { get; }

    /// <summary>The top card, or null when the pile is empty.</summary>
    PileCard? Top { get; }

    /// <summary>Index where the unbroken face-up block at the top starts (== Count when the top is face down or the pile is empty).</summary>
    int FaceUpStart { get; }
}

/// <summary>
/// An ordered stack of cards: the stock, a tableau column, a foundation, a discard pile, the
/// pot in War. It knows nothing about any game's rules; those live in the game, which decides
/// what may move and then mutates piles through undoable steps.
/// </summary>
public sealed class Pile : IReadOnlyPile
{
    private readonly List<PileCard> _cards = new();

    public Pile(PileId id) => Id = id;

    public PileId Id { get; }

    public int Count => _cards.Count;

    public bool IsEmpty => _cards.Count == 0;

    public PileCard? Top => _cards.Count == 0 ? null : _cards[^1];

    public PileCard this[int index] => _cards[index];

    public int FaceUpStart
    {
        get
        {
            var start = _cards.Count;
            while (start > 0 && _cards[start - 1].FaceUp)
            {
                start--;
            }
            return start;
        }
    }

    public void Push(Card card, bool faceUp) => _cards.Add(new PileCard(card, faceUp));

    public void PushRange(IEnumerable<PileCard> cards) => _cards.AddRange(cards);

    public PileCard Pop()
    {
        if (_cards.Count == 0)
        {
            throw new InvalidOperationException($"Pile '{Id}' is empty.");
        }
        var top = _cards[^1];
        _cards.RemoveAt(_cards.Count - 1);
        return top;
    }

    /// <summary>Removes the top <paramref name="count"/> cards and returns them bottom-to-top, so <see cref="PushRange"/> restores the same order.</summary>
    public IReadOnlyList<PileCard> PopRange(int count)
    {
        if (count < 0 || count > _cards.Count)
        {
            throw new ArgumentOutOfRangeException(nameof(count), count, $"Pile '{Id}' holds {_cards.Count} cards.");
        }
        var start = _cards.Count - count;
        var run = _cards.GetRange(start, count);
        _cards.RemoveRange(start, count);
        return run;
    }

    public void SetFaceUp(int index, bool faceUp) => _cards[index] = _cards[index] with { FaceUp = faceUp };

    public IEnumerator<PileCard> GetEnumerator() => _cards.GetEnumerator();

    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();

    public override string ToString() => $"{Id}: {string.Join(' ', _cards)}";
}
