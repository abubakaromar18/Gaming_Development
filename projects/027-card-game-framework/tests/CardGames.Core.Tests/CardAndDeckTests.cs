using CardGames.Core.Cards;
using CardGames.Core.Randomness;

namespace CardGames.Core.Tests;

public class CardAndDeckTests
{
    [Theory]
    [InlineData("AS", Rank.Ace, Suit.Spades)]
    [InlineData("th", Rank.Ten, Suit.Hearts)]
    [InlineData("10D", Rank.Ten, Suit.Diamonds)]
    [InlineData(" kc ", Rank.King, Suit.Clubs)]
    public void Parses_card_codes(string code, Rank rank, Suit suit)
    {
        Assert.Equal(new Card(rank, suit), Card.Parse(code));
    }

    [Theory]
    [InlineData("")]
    [InlineData("1S")]
    [InlineData("AX")]
    [InlineData("ASS")]
    public void Rejects_bad_codes(string code)
    {
        Assert.False(Card.TryParse(code, out _));
        Assert.Throws<FormatException>(() => Card.Parse(code));
    }

    [Fact]
    public void Every_code_round_trips()
    {
        Assert.All(Deck.Standard52, card => Assert.Equal(card, Card.Parse(card.Code)));
    }

    [Fact]
    public void Hearts_and_diamonds_are_red()
    {
        Assert.Equal(CardColor.Red, Card.Parse("5H").Color);
        Assert.Equal(CardColor.Red, Card.Parse("5D").Color);
        Assert.Equal(CardColor.Black, Card.Parse("5C").Color);
        Assert.Equal(CardColor.Black, Card.Parse("5S").Color);
    }

    [Fact]
    public void Standard_deck_has_52_distinct_cards()
    {
        Assert.Equal(52, Deck.Standard52.Distinct().Count());
        Assert.Equal(Card.Parse("AC"), Deck.Standard52[0]);
        Assert.Equal(Card.Parse("KS"), Deck.Standard52[51]);
    }

    [Fact]
    public void Pcg32_matches_the_reference_sequence()
    {
        // pcg32-demo output for seed 42, stream 54 (pcg-random.org).
        var rng = new Pcg32(42, 54);
        var expected = new uint[] { 0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293, 0xbfa4784b, 0xcbed606e };
        Assert.Equal(expected, expected.Select(_ => rng.NextUInt()).ToArray());
    }

    [Fact]
    public void Same_seed_gives_the_same_shuffle_and_different_seeds_differ()
    {
        Assert.Equal(Deck.Shuffled(new Pcg32(7)), Deck.Shuffled(new Pcg32(7)));
        Assert.NotEqual(string.Join(' ', Deck.Shuffled(new Pcg32(7))), string.Join(' ', Deck.Shuffled(new Pcg32(8))));
    }

    [Fact]
    public void Shuffle_is_a_permutation()
    {
        var shuffled = Deck.Shuffled(new Pcg32(3));
        Assert.Equal(Deck.Standard52.OrderBy(c => c.Code), shuffled.OrderBy(c => c.Code));
    }

    [Fact]
    public void Fisher_Yates_makes_every_permutation_about_equally_likely()
    {
        var rng = new Pcg32(11);
        var counts = new Dictionary<string, int>();
        const int Trials = 60_000;
        for (var i = 0; i < Trials; i++)
        {
            var items = new List<char> { 'a', 'b', 'c' };
            Deck.Shuffle(items, rng);
            var key = new string(items.ToArray());
            counts[key] = counts.GetValueOrDefault(key) + 1;
        }
        Assert.Equal(6, counts.Count);
        // Expected 10 000 each; ±10% is far outside normal noise (σ ≈ 91) but catches bias.
        Assert.All(counts.Values, count => Assert.InRange(count, 9_000, 11_000));
    }

    [Fact]
    public void NextInt_rejects_a_non_positive_bound()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new Pcg32(1).NextInt(0));
    }
}
