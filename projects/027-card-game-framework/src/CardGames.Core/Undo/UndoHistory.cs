using CardGames.Core.Piles;

namespace CardGames.Core.Undo;

/// <summary>
/// Undo and redo stacks of <see cref="Turn"/>s. Undo reverts a turn's steps last-to-first;
/// redo re-applies them first-to-last. Recording a new turn discards the redo stack, because
/// that branch of the future no longer exists.
/// </summary>
public sealed class UndoHistory
{
    private readonly List<Turn> _undo = new();
    private readonly Stack<Turn> _redo = new();

    /// <param name="capacity">Maximum turns kept for undo; 0 keeps everything. The oldest turn is dropped first.</param>
    public UndoHistory(int capacity = 0)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(capacity);
        Capacity = capacity;
    }

    public int Capacity { get; }

    public bool CanUndo => _undo.Count > 0;

    public bool CanRedo => _redo.Count > 0;

    public int UndoCount => _undo.Count;

    public int RedoCount => _redo.Count;

    public void Record(Turn turn)
    {
        ArgumentNullException.ThrowIfNull(turn);
        _redo.Clear();
        _undo.Add(turn);
        if (Capacity > 0 && _undo.Count > Capacity)
        {
            _undo.RemoveAt(0);
        }
    }

    /// <summary>Reverts the latest turn on <paramref name="table"/>; returns it, or null when there is nothing to undo.</summary>
    public Turn? Undo(Table table)
    {
        if (_undo.Count == 0)
        {
            return null;
        }
        var turn = _undo[^1];
        _undo.RemoveAt(_undo.Count - 1);
        for (var i = turn.Steps.Count - 1; i >= 0; i--)
        {
            turn.Steps[i].Revert(table);
        }
        _redo.Push(turn);
        return turn;
    }

    /// <summary>Re-applies the most recently undone turn; returns it, or null when there is nothing to redo.</summary>
    public Turn? Redo(Table table)
    {
        if (_redo.Count == 0)
        {
            return null;
        }
        var turn = _redo.Pop();
        foreach (var step in turn.Steps)
        {
            step.Apply(table);
        }
        _undo.Add(turn);
        return turn;
    }
}
