using CardGames.Core.Piles;

namespace CardGames.Core.Klondike;

public enum KlondikeMoveKind
{
    /// <summary>Turn cards from the stock onto the waste.</summary>
    Draw,

    /// <summary>Turn the waste back over to form a new stock.</summary>
    Recycle,

    /// <summary>Move one card or a run between piles.</summary>
    Transfer,
}

/// <summary>A move as data: what hints suggest, what bots choose and what <see cref="KlondikeGame.Apply"/> executes.</summary>
public readonly record struct KlondikeMove(KlondikeMoveKind Kind, PileId From, PileId To, int Count)
{
    public static KlondikeMove Draw { get; } = new(KlondikeMoveKind.Draw, KlondikePiles.Stock, KlondikePiles.Waste, 0);

    public static KlondikeMove Recycle { get; } = new(KlondikeMoveKind.Recycle, KlondikePiles.Waste, KlondikePiles.Stock, 0);

    public static KlondikeMove Transfer(PileId from, PileId to, int count = 1) => new(KlondikeMoveKind.Transfer, from, to, count);

    public override string ToString() => Kind switch
    {
        KlondikeMoveKind.Draw => "draw",
        KlondikeMoveKind.Recycle => "recycle the waste",
        _ => Count == 1 ? $"{From} → {To}" : $"{From} → {To} ({Count} cards)",
    };
}

/// <summary>The outcome of a player action. Illegal moves are ordinary results, not exceptions.</summary>
public readonly record struct MoveResult(bool Succeeded, string Message)
{
    public static MoveResult Ok(string message) => new(true, message);

    public static MoveResult Rejected(string reason) => new(false, reason);
}
