using CardGames.Core.Piles;

namespace CardGames.Core.Undo;

/// <summary>Everything one player action did, including automatic follow-ups (a revealed card, auto-moves).</summary>
public sealed record Turn(string Label, IReadOnlyList<ITableStep> Steps);

/// <summary>
/// Applies steps as a game executes an action and remembers them. If the action fails
/// halfway (an exception from a step), <see cref="Rollback"/> puts the table back, so an
/// action is all-or-nothing, like a database transaction.
/// </summary>
public sealed class TurnRecorder
{
    private readonly Table _table;
    private readonly List<ITableStep> _steps = new();

    public TurnRecorder(Table table) => _table = table;

    public bool HasSteps => _steps.Count > 0;

    /// <summary>Applies the step now and records it.</summary>
    public void Do(ITableStep step)
    {
        step.Apply(_table);
        _steps.Add(step);
    }

    public void Rollback()
    {
        for (var i = _steps.Count - 1; i >= 0; i--)
        {
            _steps[i].Revert(_table);
        }
        _steps.Clear();
    }

    public Turn Commit(string label)
    {
        var turn = new Turn(label, _steps.ToArray());
        _steps.Clear();
        return turn;
    }
}
