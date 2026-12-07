using CardGames.Core.Cards;
using CardGames.Core.Piles;
using CardGames.Core.Randomness;

namespace CardGames.Core.War;

public enum WarPlayer
{
    A,
    B,
}

/// <summary>One battle: the cards that decided it, how many wars it took and who collected the pot.</summary>
public sealed record WarRound(Card DecidingA, Card DecidingB, int Wars, WarPlayer Winner, int PotSize, bool EndedGame);

/// <summary>
/// The children's game War, here to prove the framework is reusable: it shares the deck,
/// shuffle, <see cref="Hand"/> and <see cref="Pile"/> types with Klondike and adds only its
/// own rules. Each player flips their front card; higher rank (Ace high) takes both. On a tie
/// each player adds three cards face down and flips again: a "war".
/// </summary>
public sealed class WarGame
{
    public const int FaceDownPerWar = 3;

    private readonly Hand _a;
    private readonly Hand _b;
    private readonly IRandom _rng;

    /// <summary>Shuffles a fresh deck with <paramref name="rng"/> and deals it alternately.</summary>
    public WarGame(IRandom rng)
    {
        ArgumentNullException.ThrowIfNull(rng);
        _rng = rng;
        var deck = Deck.Shuffled(rng);
        _a = new Hand(deck.Where((_, i) => i % 2 == 0));
        _b = new Hand(deck.Where((_, i) => i % 2 == 1));
    }

    /// <summary>Starts from chosen hands (front card first). Used by tests and puzzles.</summary>
    public WarGame(IEnumerable<Card> handA, IEnumerable<Card> handB, IRandom rng)
    {
        ArgumentNullException.ThrowIfNull(rng);
        _rng = rng;
        _a = new Hand(handA);
        _b = new Hand(handB);
        if (_a.Concat(_b).Distinct().Count() != _a.Count + _b.Count)
        {
            throw new ArgumentException("A card may appear only once across both hands.");
        }
    }

    public IReadOnlyList<Card> HandA => _a;

    public IReadOnlyList<Card> HandB => _b;

    public int Rounds { get; private set; }

    public WarPlayer? Winner =>
        _a.IsEmpty ? WarPlayer.B : _b.IsEmpty ? WarPlayer.A : null;

    /// <summary>War plays Ace high.</summary>
    public static int Strength(Card card) => card.Rank == Rank.Ace ? 14 : (int)card.Rank;

    public WarRound PlayRound()
    {
        if (Winner is not null)
        {
            throw new InvalidOperationException("The game is already over.");
        }

        var pot = new Pile(new PileId("pot"));
        var wars = 0;
        Card lastA = default, lastB = default;
        while (true)
        {
            // A player who cannot flip a card loses the battle and, with no cards left, the game.
            if (_a.IsEmpty || _b.IsEmpty)
            {
                var winner = _a.IsEmpty ? WarPlayer.B : WarPlayer.A;
                return Collect(pot, winner, lastA, lastB, wars);
            }

            lastA = _a.TakeFirst();
            lastB = _b.TakeFirst();
            pot.Push(lastA, faceUp: true);
            pot.Push(lastB, faceUp: true);

            var difference = Strength(lastA) - Strength(lastB);
            if (difference != 0)
            {
                return Collect(pot, difference > 0 ? WarPlayer.A : WarPlayer.B, lastA, lastB, wars);
            }

            // War: up to three face down each, always keeping one card back to flip if possible.
            wars++;
            AddFaceDown(_a, pot);
            AddFaceDown(_b, pot);
        }
    }

    /// <summary>Plays until someone holds every card or the round limit hits (War can run very long).</summary>
    public WarPlayer? PlayToEnd(int maxRounds)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maxRounds);
        while (Winner is null && Rounds < maxRounds)
        {
            PlayRound();
        }
        return Winner;
    }

    private static void AddFaceDown(Hand hand, Pile pot)
    {
        var count = Math.Min(FaceDownPerWar, hand.Count - 1);
        for (var i = 0; i < count; i++)
        {
            pot.Push(hand.TakeFirst(), faceUp: false);
        }
    }

    private WarRound Collect(Pile pot, WarPlayer winner, Card a, Card b, int wars)
    {
        // Won cards go to the back in a shuffled order. Returning them in a fixed order can
        // make War loop forever; the injected RNG keeps the game reproducible per seed.
        var won = pot.PopRange(pot.Count).Select(c => c.Card).ToList();
        Deck.Shuffle(won, _rng);
        (winner == WarPlayer.A ? _a : _b).AddRange(won);
        Rounds++;
        return new WarRound(a, b, wars, winner, won.Count, Winner is not null);
    }
}
