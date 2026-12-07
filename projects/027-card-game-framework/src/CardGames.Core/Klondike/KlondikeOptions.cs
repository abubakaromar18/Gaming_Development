namespace CardGames.Core.Klondike;

/// <summary>
/// Points per event, as in the classic Windows "standard" scoring. Negative values are
/// penalties; the score never drops below zero.
/// </summary>
public sealed record KlondikeScoring
{
    public int WasteToTableau { get; init; } = 5;
    public int ToFoundation { get; init; } = 10;
    public int RevealTableauCard { get; init; } = 5;
    public int FoundationToTableau { get; init; } = -15;
    public int RecycleDrawOne { get; init; } = -100;
    public int RecycleDrawThree { get; init; } = -20;

    public static KlondikeScoring Standard { get; } = new();

    public static KlondikeScoring None { get; } = new()
    {
        WasteToTableau = 0,
        ToFoundation = 0,
        RevealTableauCard = 0,
        FoundationToTableau = 0,
        RecycleDrawOne = 0,
        RecycleDrawThree = 0,
    };
}

/// <summary>House rules and tuning for one game. Validated once when the game is created.</summary>
public sealed record KlondikeOptions
{
    /// <summary>Cards turned from the stock per draw: 1 (easier) or 3 (classic).</summary>
    public int DrawCount { get; init; } = 1;

    /// <summary>How many times the waste may be turned back into the stock; null means unlimited.</summary>
    public int? RecycleLimit { get; init; }

    /// <summary>After each action, send cards to the foundations when no later move could need them.</summary>
    public bool AutoMoveSafeCards { get; init; } = true;

    /// <summary>Seconds between cards while auto-complete flies the last cards home.</summary>
    public double AutoCompleteInterval { get; init; } = 0.08;

    /// <summary>Turns kept for undo; 0 keeps the whole game.</summary>
    public int UndoCapacity { get; init; }

    public KlondikeScoring Scoring { get; init; } = KlondikeScoring.Standard;

    public static KlondikeOptions Default { get; } = new();

    public void Validate()
    {
        if (DrawCount is not (1 or 3))
        {
            throw new ArgumentOutOfRangeException(nameof(DrawCount), DrawCount, "Klondike draws 1 or 3 cards.");
        }
        if (RecycleLimit is < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(RecycleLimit), RecycleLimit, "Must be null (unlimited) or at least 0.");
        }
        if (!(AutoCompleteInterval > 0) || double.IsInfinity(AutoCompleteInterval))
        {
            throw new ArgumentOutOfRangeException(nameof(AutoCompleteInterval), AutoCompleteInterval, "Must be a positive number of seconds.");
        }
        if (UndoCapacity < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(UndoCapacity), UndoCapacity, "Must be 0 (unlimited) or positive.");
        }
        ArgumentNullException.ThrowIfNull(Scoring);
    }
}
