using CardGames.Core.Cards;
using CardGames.Core.Piles;
using CardGames.Core.Randomness;
using CardGames.Core.Undo;
using static CardGames.Core.Klondike.KlondikePiles;

namespace CardGames.Core.Klondike;

/// <summary>
/// Klondike Solitaire on top of the card framework. The game decides what is legal and turns
/// each player action into a <see cref="Turn"/> of undoable steps: the move itself, the
/// automatic reveal of the card underneath, score changes and any safe auto-moves. Undo pops
/// whole turns, so one undo always takes back exactly one thing the player did.
/// </summary>
public sealed class KlondikeGame
{
    public const string ScoreCounter = "score";
    public const string MovesCounter = "moves";
    public const string RecyclesCounter = "recycles";

    private readonly Table _table;
    private readonly UndoHistory _history;
    private double _autoCompleteTimer;

    private KlondikeGame(Table table, KlondikeOptions options)
    {
        options.Validate();
        Options = options;
        _table = table;
        _history = new UndoHistory(options.UndoCapacity);
    }

    public KlondikeOptions Options { get; }

    public IReadOnlyPile Stock => _table[KlondikePiles.Stock];

    public IReadOnlyPile Waste => _table[KlondikePiles.Waste];

    public int Score => _table.Counter(ScoreCounter);

    public int Moves => _table.Counter(MovesCounter);

    public int Recycles => _table.Counter(RecyclesCounter);

    /// <summary>Seconds of play so far. Advanced only by <see cref="Update"/>; the game never reads a clock.</summary>
    public double ElapsedSeconds { get; private set; }

    public bool IsAutoCompleting { get; private set; }

    public bool CanUndo => _history.CanUndo;

    public bool CanRedo => _history.CanRedo;

    public bool IsWon =>
        Stock.IsEmpty && Waste.IsEmpty && Tableau.All(id => _table[id].IsEmpty);

    public bool CanRecycle => Options.RecycleLimit is not int limit || Recycles < limit;

    /// <summary>Auto-complete is offered once nothing is hidden: stock and waste used up, every tableau card face up.</summary>
    public bool CanAutoComplete =>
        !IsWon && Stock.IsEmpty && Waste.IsEmpty && Tableau.All(id => _table[id].FaceUpStart == 0);

    /// <summary>Deals a new game from a seeded shuffle: the same seed is always the same deal.</summary>
    public static KlondikeGame Deal(IRandom rng, KlondikeOptions? options = null) => FromDeck(Deck.Shuffled(rng), options);

    /// <summary>Deals <paramref name="deck"/> (index 0 dealt first) the way a person would.</summary>
    public static KlondikeGame FromDeck(IReadOnlyList<Card> deck, KlondikeOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(deck);
        if (deck.Count != 52 || deck.Distinct().Count() != 52)
        {
            throw new ArgumentException("Klondike needs a full deck of 52 distinct cards.", nameof(deck));
        }

        var table = CreateTable();
        var next = 0;
        // Row by row across the columns: column i ends with i + 1 cards, only the last face up.
        for (var row = 0; row < TableauCount; row++)
        {
            for (var column = row; column < TableauCount; column++)
            {
                table[Tableau[column]].Push(deck[next++], faceUp: column == row);
            }
        }
        // The other 24 cards form the stock, face down; the deck's last card is on top.
        while (next < deck.Count)
        {
            table[KlondikePiles.Stock].Push(deck[next++], faceUp: false);
        }
        return new KlondikeGame(table, options ?? KlondikeOptions.Default);
    }

    /// <summary>
    /// Starts from an arbitrary position (puzzles, tests, a loaded save). The game takes
    /// ownership of <paramref name="table"/>. Partial decks are allowed; impossible positions are not.
    /// </summary>
    public static KlondikeGame FromTable(Table table, KlondikeOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(table);
        if (!table.PileIds.SequenceEqual(All))
        {
            throw new ArgumentException("The table must have exactly the Klondike piles (see KlondikePiles.CreateTable).", nameof(table));
        }
        var duplicate = table.AllCards().GroupBy(c => c).FirstOrDefault(g => g.Count() > 1);
        if (duplicate is not null)
        {
            throw new ArgumentException($"Card {duplicate.Key} appears more than once.", nameof(table));
        }
        if (table[KlondikePiles.Stock].Any(c => c.FaceUp))
        {
            throw new ArgumentException("Stock cards must be face down.", nameof(table));
        }
        if (table[KlondikePiles.Waste].Any(c => !c.FaceUp))
        {
            throw new ArgumentException("Waste cards must be face up.", nameof(table));
        }
        foreach (var id in Foundations)
        {
            var pile = table[id];
            for (var i = 0; i < pile.Count; i++)
            {
                if (!pile[i].FaceUp || !KlondikeRules.CanPlaceOnFoundation(pile[i].Card, i == 0 ? null : pile[i - 1]))
                {
                    throw new ArgumentException($"Foundation {id} must be one suit, face up, built up from the Ace.", nameof(table));
                }
            }
        }
        foreach (var id in Tableau)
        {
            var pile = table[id];
            if (pile.Count(c => c.FaceUp) != pile.Count - pile.FaceUpStart || pile.Top is { FaceUp: false })
            {
                throw new ArgumentException($"Column {id} must be face-down cards under face-up cards, with a face-up top.", nameof(table));
            }
        }
        return new KlondikeGame(table, options ?? KlondikeOptions.Default);
    }

    public IReadOnlyPile Pile(PileId id) => _table[RequireKnown(id)];

    public IReadOnlyPile Foundation(int index) => _table[Foundations[index]];

    public IReadOnlyPile Column(int index) => _table[Tableau[index]];

    /// <summary>Canonical text of the whole position, including score and counters.</summary>
    public string Fingerprint() => _table.Fingerprint();

    /// <summary>Turns cards from the stock, or turns the waste back over when the stock is empty.</summary>
    public MoveResult Draw()
    {
        var stock = _table[KlondikePiles.Stock];
        var waste = _table[KlondikePiles.Waste];
        if (!stock.IsEmpty)
        {
            var count = Math.Min(Options.DrawCount, stock.Count);
            return Execute(count == 1 ? "draw" : $"draw {count}",
                turn => turn.Do(new DealStep(KlondikePiles.Stock, KlondikePiles.Waste, count, faceUp: true)));
        }
        if (waste.IsEmpty)
        {
            return MoveResult.Rejected("The stock and the waste are both empty.");
        }
        if (!CanRecycle)
        {
            return MoveResult.Rejected($"No redeals left (limit {Options.RecycleLimit}).");
        }

        var penalty = Options.DrawCount == 1 ? Options.Scoring.RecycleDrawOne : Options.Scoring.RecycleDrawThree;
        return Execute("recycle the waste", turn =>
        {
            turn.Do(new DealStep(KlondikePiles.Waste, KlondikePiles.Stock, waste.Count, faceUp: false));
            turn.Do(new CounterStep(RecyclesCounter, 1));
            AddScore(turn, penalty);
        });
    }

    /// <summary>Moves the top <paramref name="count"/> cards of <paramref name="from"/> onto <paramref name="to"/>.</summary>
    public MoveResult Move(PileId from, PileId to, int count = 1)
    {
        RequireKnown(from);
        RequireKnown(to);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);

        var problem = CheckTransfer(from, to, count);
        if (problem is not null)
        {
            return MoveResult.Rejected(problem);
        }
        return Execute(KlondikeMove.Transfer(from, to, count).ToString(), turn => DoTransfer(turn, from, to, count));
    }

    public MoveResult Apply(KlondikeMove move) => move.Kind switch
    {
        KlondikeMoveKind.Draw or KlondikeMoveKind.Recycle => Draw(),
        _ => Move(move.From, move.To, move.Count),
    };

    /// <summary>
    /// The "double-click" move: send the top card home if it can go, otherwise move the
    /// longest run that fits somewhere, preferring a built column over an empty one.
    /// </summary>
    public MoveResult AutoMove(PileId from)
    {
        RequireKnown(from);
        return BestMoveFrom(from) is { } move ? Apply(move) : MoveResult.Rejected($"No move for {from}.");
    }

    /// <summary>Every legal action in the current position (draw/recycle first).</summary>
    public IReadOnlyList<KlondikeMove> LegalMoves()
    {
        var moves = new List<KlondikeMove>();
        if (!Stock.IsEmpty)
        {
            moves.Add(KlondikeMove.Draw);
        }
        else if (!Waste.IsEmpty && CanRecycle)
        {
            moves.Add(KlondikeMove.Recycle);
        }

        var targets = Foundations.Concat(Tableau).ToArray();
        foreach (var from in Foundations.Prepend(KlondikePiles.Waste).Concat(Tableau))
        {
            var pile = _table[from];
            var maxCount = IsTableau(from) ? pile.Count - pile.FaceUpStart : Math.Min(1, pile.Count);
            for (var count = 1; count <= maxCount; count++)
            {
                foreach (var to in targets)
                {
                    if (CheckTransfer(from, to, count) is null)
                    {
                        moves.Add(KlondikeMove.Transfer(from, to, count));
                    }
                }
            }
        }
        return moves;
    }

    /// <summary>
    /// A greedy hint: the best-rated legal move, or null when nothing useful is left. Every
    /// suggested move makes progress (a card goes home, a hidden card is revealed, the waste
    /// shrinks, or the stock turns), so a player or bot following hints cannot cycle forever.
    /// </summary>
    public KlondikeMove? Hint()
    {
        KlondikeMove? best = null;
        var bestRating = 0;
        foreach (var move in LegalMoves())
        {
            var rating = Rate(move);
            if (rating > bestRating)
            {
                best = move;
                bestRating = rating;
            }
        }
        return best;
    }

    public bool Undo()
    {
        if (_history.Undo(_table) is null)
        {
            return false;
        }
        IsAutoCompleting = false;
        return true;
    }

    public bool Redo()
    {
        if (_history.Redo(_table) is null)
        {
            return false;
        }
        IsAutoCompleting = false;
        return true;
    }

    /// <summary>Starts flying the remaining cards home, one every <see cref="KlondikeOptions.AutoCompleteInterval"/> seconds of <see cref="Update"/>.</summary>
    public bool StartAutoComplete()
    {
        if (!CanAutoComplete)
        {
            return false;
        }
        IsAutoCompleting = true;
        _autoCompleteTimer = 0;
        return true;
    }

    /// <summary>
    /// Advances game time by <paramref name="dt"/> seconds. Auto-complete uses an accumulator,
    /// so one 1-second update and a hundred 10 ms updates play the same number of cards.
    /// </summary>
    public void Update(double dt)
    {
        if (!(dt >= 0) || double.IsInfinity(dt))
        {
            throw new ArgumentOutOfRangeException(nameof(dt), dt, "dt must be a finite, non-negative number of seconds.");
        }
        if (!IsWon)
        {
            ElapsedSeconds += dt;
        }
        if (!IsAutoCompleting)
        {
            return;
        }

        _autoCompleteTimer += dt;
        while (IsAutoCompleting && _autoCompleteTimer >= Options.AutoCompleteInterval)
        {
            _autoCompleteTimer -= Options.AutoCompleteInterval;
            AutoCompleteStep();
        }
    }

    private void AutoCompleteStep()
    {
        // Lowest rank first, like a person sweeping the table: it is always placeable when
        // the columns are proper runs, because every lower card is already home.
        KlondikeMove? next = null;
        var lowest = int.MaxValue;
        foreach (var from in Tableau.Prepend(KlondikePiles.Waste))
        {
            if (_table[from].Top is not { FaceUp: true } top || (int)top.Card.Rank >= lowest)
            {
                continue;
            }
            if (FoundationFor(top.Card) is PileId home)
            {
                next = KlondikeMove.Transfer(from, home);
                lowest = (int)top.Card.Rank;
            }
        }

        if (next is not { } move)
        {
            IsAutoCompleting = false;
            return;
        }
        Apply(move);
        if (IsWon)
        {
            IsAutoCompleting = false;
        }
    }

    /// <summary>Runs one player action as an all-or-nothing turn and records it for undo.</summary>
    private MoveResult Execute(string label, Action<TurnRecorder> action)
    {
        var turn = new TurnRecorder(_table);
        var autoMoves = 0;
        try
        {
            action(turn);
            turn.Do(new CounterStep(MovesCounter, 1));
            if (Options.AutoMoveSafeCards)
            {
                autoMoves = PlaySafeCards(turn);
            }
        }
        catch
        {
            turn.Rollback();
            throw;
        }

        if (autoMoves > 0)
        {
            label += $" (+{autoMoves} auto)";
        }
        _history.Record(turn.Commit(label));
        return MoveResult.Ok(label);
    }

    private void DoTransfer(TurnRecorder turn, PileId from, PileId to, int count)
    {
        turn.Do(new MoveStep(from, to, count));
        var points = PointsFor(from, to);
        if (points != 0)
        {
            AddScore(turn, points);
        }
        RevealTop(turn, from);
    }

    /// <summary>Klondike turns over a tableau card as soon as it is uncovered. It is part of the same turn, so undo hides it again.</summary>
    private void RevealTop(TurnRecorder turn, PileId pile)
    {
        if (IsTableau(pile) && _table[pile].Top is { FaceUp: false })
        {
            turn.Do(new FlipTopStep(pile));
            AddScore(turn, Options.Scoring.RevealTableauCard);
        }
    }

    private void AddScore(TurnRecorder turn, int delta)
    {
        if (delta != 0)
        {
            turn.Do(new CounterStep(ScoreCounter, delta, floor: 0));
        }
    }

    private int PointsFor(PileId from, PileId to)
    {
        var scoring = Options.Scoring;
        if (IsFoundation(to))
        {
            return scoring.ToFoundation;
        }
        if (from == KlondikePiles.Waste)
        {
            return scoring.WasteToTableau;
        }
        return IsFoundation(from) ? scoring.FoundationToTableau : 0;
    }

    private int PlaySafeCards(TurnRecorder turn)
    {
        var played = 0;
        bool progress;
        do
        {
            progress = false;
            foreach (var from in Tableau.Prepend(KlondikePiles.Waste))
            {
                if (_table[from].Top is not { FaceUp: true } top
                    || !KlondikeRules.IsSafeToAutoMove(top.Card, FoundationHeight)
                    || FoundationFor(top.Card) is not PileId home)
                {
                    continue;
                }
                DoTransfer(turn, from, home, 1);
                played++;
                progress = true;
            }
        }
        while (progress);
        return played;
    }

    private PileId? FoundationFor(Card card)
    {
        foreach (var id in Foundations)
        {
            if (KlondikeRules.CanPlaceOnFoundation(card, _table[id].Top))
            {
                return id;
            }
        }
        return null;
    }

    private int FoundationHeight(Suit suit)
    {
        foreach (var id in Foundations)
        {
            if (_table[id].Top is { } top && top.Card.Suit == suit)
            {
                return (int)top.Card.Rank;
            }
        }
        return 0;
    }

    /// <summary>Why a transfer is illegal, in words for the player, or null when it is legal.</summary>
    private string? CheckTransfer(PileId from, PileId to, int count)
    {
        if (from == to)
        {
            return "A pile can't move onto itself.";
        }
        if (from == KlondikePiles.Stock)
        {
            return "Cards leave the stock by drawing.";
        }
        if (to == KlondikePiles.Stock || to == KlondikePiles.Waste)
        {
            return $"Cards can't be placed on the {to}.";
        }
        if (IsFoundation(from) && IsFoundation(to))
        {
            return "Cards don't move between foundations.";
        }

        var source = _table[from];
        if (source.IsEmpty)
        {
            return $"{from} is empty.";
        }
        if (count > 1 && !IsTableau(from))
        {
            return $"Only one card at a time can leave {from}.";
        }
        if (count > 1 && IsFoundation(to))
        {
            return "Foundations take one card at a time.";
        }
        if (count > source.Count)
        {
            return $"{from} holds only {source.Count} cards.";
        }

        var start = source.Count - count;
        if (!KlondikeRules.IsMovableRun(source, start))
        {
            return count == 1 ? $"The top of {from} is face down." : $"The top {count} cards of {from} are not a face-up run.";
        }

        var moving = source[start].Card;
        var target = _table[to].Top;
        if (IsFoundation(to))
        {
            if (KlondikeRules.CanPlaceOnFoundation(moving, target))
            {
                return null;
            }
            return target is null ? "Only an Ace can start a foundation." : $"{moving} can't go on {target.Value.Card} in a foundation.";
        }
        if (KlondikeRules.CanStackOnTableau(moving, target))
        {
            return null;
        }
        return target is null
            ? "Only a King can fill an empty column."
            : $"{moving} can't go on {target.Value.Card}: it needs an opposite-colour card one rank higher.";
    }

    private KlondikeMove? BestMoveFrom(PileId from)
    {
        var source = _table[from];
        if (from == KlondikePiles.Stock || source.IsEmpty)
        {
            return null;
        }
        if (!IsFoundation(from) && FoundationFor(source[^1].Card) is PileId home && CheckTransfer(from, home, 1) is null)
        {
            return KlondikeMove.Transfer(from, home);
        }

        var maxCount = IsTableau(from) ? source.Count - source.FaceUpStart : 1;
        var targets = Tableau.OrderBy(id => _table[id].IsEmpty).ToArray();
        for (var count = maxCount; count >= 1; count--)
        {
            foreach (var to in targets)
            {
                // Moving a whole column into another empty column changes nothing.
                var pointless = count == source.Count && IsTableau(from) && _table[to].IsEmpty;
                if (!pointless && CheckTransfer(from, to, count) is null)
                {
                    return KlondikeMove.Transfer(from, to, count);
                }
            }
        }
        return null;
    }

    /// <summary>How useful a move is for hints; 0 means "legal but pointless".</summary>
    private int Rate(KlondikeMove move)
    {
        if (move.Kind != KlondikeMoveKind.Transfer)
        {
            return 1;
        }

        var source = _table[move.From];
        var start = source.Count - move.Count;
        var reveals = IsTableau(move.From) && start > 0 && !source[start - 1].FaceUp;
        if (IsFoundation(move.To))
        {
            return 100 + (reveals ? 20 : 0);
        }
        if (IsFoundation(move.From))
        {
            return 0;
        }
        if (move.From == KlondikePiles.Waste)
        {
            return 40;
        }
        if (reveals)
        {
            // Prefer digging into the column with the most hidden cards.
            return 60 + start;
        }
        // Emptying a column only helps when a King needs one and none is free yet.
        var emptiesColumn = start == 0 && !_table[move.To].IsEmpty;
        var columnIsFree = Tableau.Any(id => _table[id].IsEmpty);
        return emptiesColumn && !columnIsFree && KingIsWaiting() ? 50 : 0;
    }

    /// <summary>A King that an empty column would help: on the waste, or heading a run that sits on hidden cards.</summary>
    private bool KingIsWaiting()
    {
        if (Waste.Top is { Card.Rank: Rank.King })
        {
            return true;
        }
        return Tableau.Select(id => _table[id]).Any(pile =>
            pile.FaceUpStart > 0 && pile.FaceUpStart < pile.Count && pile[pile.FaceUpStart].Card.Rank == Rank.King);
    }

    private static PileId RequireKnown(PileId id) =>
        All.Contains(id) ? id : throw new ArgumentException($"'{id}' is not a Klondike pile.", nameof(id));
}
