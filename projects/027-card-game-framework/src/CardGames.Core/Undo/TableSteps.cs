using CardGames.Core.Piles;

namespace CardGames.Core.Undo;

/// <summary>
/// One reversible change to a <see cref="Table"/>. Games never edit piles directly during
/// play; they express every effect as steps, so undo is "revert the steps in reverse order"
/// for every game built on the framework, with no per-game undo code.
/// </summary>
public interface ITableStep
{
    void Apply(Table table);

    /// <summary>Exactly reverses the most recent <see cref="Apply"/> on the same table state.</summary>
    void Revert(Table table);
}

/// <summary>Moves the top <see cref="Count"/> cards from one pile to another, keeping their order and faces (a run in a tableau).</summary>
public sealed class MoveStep : ITableStep
{
    public MoveStep(PileId from, PileId to, int count)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);
        From = from;
        To = to;
        Count = count;
    }

    public PileId From { get; }

    public PileId To { get; }

    public int Count { get; }

    public void Apply(Table table) => table[To].PushRange(table[From].PopRange(Count));

    public void Revert(Table table) => table[From].PushRange(table[To].PopRange(Count));

    public override string ToString() => $"move {Count} {From}→{To}";
}

/// <summary>Turns the top card of a pile over (revealing a tableau card, or hiding it again on undo).</summary>
public sealed class FlipTopStep : ITableStep
{
    public FlipTopStep(PileId pile) => Pile = pile;

    public PileId Pile { get; }

    public void Apply(Table table) => Flip(table);

    public void Revert(Table table) => Flip(table);

    private void Flip(Table table)
    {
        var pile = table[Pile];
        if (pile.IsEmpty)
        {
            throw new InvalidOperationException($"Cannot flip the top of empty pile '{Pile}'.");
        }
        pile.SetFaceUp(pile.Count - 1, !pile[^1].FaceUp);
    }

    public override string ToString() => $"flip {Pile}";
}

/// <summary>
/// Deals cards one at a time from the top of one pile onto another, setting each card's face.
/// One at a time means the order reverses, which is exactly what turning cards over does:
/// stock → waste in Klondike, and the waste turned back into the stock on a redeal.
/// </summary>
public sealed class DealStep : ITableStep
{
    // Faces before the deal, captured by Apply so Revert can restore them exactly.
    private bool[]? _originalFaces;

    public DealStep(PileId from, PileId to, int count, bool faceUp)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);
        From = from;
        To = to;
        Count = count;
        FaceUp = faceUp;
    }

    public PileId From { get; }

    public PileId To { get; }

    public int Count { get; }

    public bool FaceUp { get; }

    public void Apply(Table table)
    {
        var from = table[From];
        var to = table[To];
        if (from.Count < Count)
        {
            throw new InvalidOperationException($"Pile '{From}' holds {from.Count} cards; cannot deal {Count}.");
        }
        _originalFaces = new bool[Count];
        for (var i = 0; i < Count; i++)
        {
            var card = from.Pop();
            _originalFaces[i] = card.FaceUp;
            to.Push(card.Card, FaceUp);
        }
    }

    public void Revert(Table table)
    {
        var faces = _originalFaces ?? throw new InvalidOperationException("Revert called before Apply.");
        var from = table[From];
        var to = table[To];
        for (var i = Count - 1; i >= 0; i--)
        {
            from.Push(to.Pop().Card, faces[i]);
        }
    }

    public override string ToString() => $"deal {Count} {From}→{To}";
}

/// <summary>
/// Adds to a named counter, optionally clamped at a floor (a score that cannot go below 0).
/// It remembers the delta it actually applied, so undoing a clamped penalty is still exact.
/// </summary>
public sealed class CounterStep : ITableStep
{
    private int? _applied;

    public CounterStep(string counter, int delta, int? floor = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(counter);
        Counter = counter;
        Delta = delta;
        Floor = floor;
    }

    public string Counter { get; }

    public int Delta { get; }

    public int? Floor { get; }

    public void Apply(Table table)
    {
        var before = table.Counter(Counter);
        var after = before + Delta;
        if (Floor is int floor && after < floor)
        {
            // Clamp at the floor, but never raise a value that was already below it.
            after = Math.Min(before, floor);
        }
        _applied = after - before;
        table.SetCounter(Counter, after);
    }

    public void Revert(Table table)
    {
        var applied = _applied ?? throw new InvalidOperationException("Revert called before Apply.");
        table.SetCounter(Counter, table.Counter(Counter) - applied);
    }

    public override string ToString() => $"{Counter} {Delta:+#;-#;0}";
}
