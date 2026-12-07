namespace CardGames.Core.Cards;

public enum Suit
{
    Clubs,
    Diamonds,
    Hearts,
    Spades,
}

/// <summary>Ace is low (1) here. Games that play Ace high (War) map it themselves.</summary>
public enum Rank
{
    Ace = 1,
    Two,
    Three,
    Four,
    Five,
    Six,
    Seven,
    Eight,
    Nine,
    Ten,
    Jack,
    Queen,
    King,
}

public enum CardColor
{
    Black,
    Red,
}

/// <summary>
/// A playing card as an immutable value. Whether it is face up is a fact about where the
/// card lies (see <see cref="Piles.PileCard"/>), not about the card, so it is not stored here.
/// </summary>
public readonly record struct Card(Rank Rank, Suit Suit)
{
    private const string RankCodes = "A23456789TJQK";
    private const string SuitCodes = "CDHS";

    public CardColor Color => Suit is Suit.Diamonds or Suit.Hearts ? CardColor.Red : CardColor.Black;

    /// <summary>Two-character code such as "AS", "TH" or "7C". Stable: used in fingerprints and saves.</summary>
    public string Code => $"{RankCodes[(int)Rank - 1]}{SuitCodes[(int)Suit]}";

    public override string ToString() => Code;

    /// <summary>Parses "AS", "th", "10H" or "7c". Throws <see cref="FormatException"/> on bad input.</summary>
    public static Card Parse(string code) =>
        TryParse(code, out var card) ? card : throw new FormatException($"'{code}' is not a card code like AS, TH or 10H.");

    public static bool TryParse(string? code, out Card card)
    {
        card = default;
        if (string.IsNullOrWhiteSpace(code))
        {
            return false;
        }

        var text = code.Trim().ToUpperInvariant();
        if (text.StartsWith("10", StringComparison.Ordinal))
        {
            text = "T" + text[2..];
        }
        if (text.Length != 2)
        {
            return false;
        }

        var rank = RankCodes.IndexOf(text[0]);
        var suit = SuitCodes.IndexOf(text[1]);
        if (rank < 0 || suit < 0)
        {
            return false;
        }

        card = new Card((Rank)(rank + 1), (Suit)suit);
        return true;
    }
}
