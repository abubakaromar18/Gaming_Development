using System.Text;
using CardGames.Core.Cards;

namespace CardGames.Core.Piles;

/// <summary>
/// The whole mutable state of a card game: a fixed set of named piles plus named integer
/// counters (score, move count, redeals). Keeping both here means every change, including
/// the score, can be an undoable <see cref="Undo.ITableStep"/>, so undo never misses a field.
/// </summary>
public sealed class Table
{
    private readonly Dictionary<PileId, Pile> _piles = new();
    private readonly List<PileId> _order = new();
    private readonly SortedDictionary<string, int> _counters = new(StringComparer.Ordinal);

    public Table(IEnumerable<PileId> pileIds)
    {
        foreach (var id in pileIds)
        {
            if (_piles.ContainsKey(id))
            {
                throw new ArgumentException($"Pile '{id}' is listed twice.", nameof(pileIds));
            }
            _piles.Add(id, new Pile(id));
            _order.Add(id);
        }
    }

    /// <summary>Pile ids in the order they were declared (the order fingerprints use).</summary>
    public IReadOnlyList<PileId> PileIds => _order;

    public IReadOnlyDictionary<string, int> Counters => _counters;

    public bool Contains(PileId id) => _piles.ContainsKey(id);

    public Pile this[PileId id] =>
        _piles.TryGetValue(id, out var pile) ? pile : throw new KeyNotFoundException($"There is no pile '{id}' on this table.");

    /// <summary>A missing counter reads as 0.</summary>
    public int Counter(string name) => _counters.TryGetValue(name, out var value) ? value : 0;

    public void SetCounter(string name, int value) => _counters[name] = value;

    public IEnumerable<Card> AllCards() => _order.SelectMany(id => _piles[id]).Select(c => c.Card);

    /// <summary>
    /// A canonical text form of every pile (with face state) and counter. Two tables with the
    /// same fingerprint are the same position, which is how tests prove undo is exact.
    /// </summary>
    public string Fingerprint()
    {
        var text = new StringBuilder();
        foreach (var id in _order)
        {
            text.Append(_piles[id]).Append('\n');
        }
        // A counter at 0 reads the same as a missing one, so it is left out.
        foreach (var (name, value) in _counters.Where(c => c.Value != 0))
        {
            text.Append(name).Append('=').Append(value).Append('\n');
        }
        return text.ToString();
    }
}
