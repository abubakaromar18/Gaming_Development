using CardGames.Core.Cards;
using CardGames.Core.Klondike;
using CardGames.Core.Piles;
using CardGames.Core.Randomness;
using static CardGames.Core.Tests.Layout;

namespace CardGames.Core.Tests;

public class KlondikeSetupTests
{
    [Fact]
    public void Deal_builds_the_classic_layout()
    {
        var game = KlondikeGame.Deal(new Pcg32(1));

        for (var i = 0; i < KlondikePiles.TableauCount; i++)
        {
            var column = game.Column(i);
            Assert.Equal(i + 1, column.Count);
            Assert.Equal(i, column.FaceUpStart);
        }
        Assert.Equal(24, game.Stock.Count);
        Assert.All(game.Stock, card => Assert.False(card.FaceUp));
        Assert.True(game.Waste.IsEmpty);
        Assert.Equal(0, game.Score);
    }

    [Fact]
    public void FromDeck_deals_row_by_row_like_a_person()
    {
        var game = KlondikeGame.FromDeck(Deck.Standard52);

        Assert.Equal("AC", Codes(game.Column(0)));
        Assert.Equal("#2C 8C", Codes(game.Column(1)));
        Assert.Equal(Card.Parse("KS"), game.Stock.Top!.Value.Card);
    }

    [Fact]
    public void Same_seed_is_the_same_deal()
    {
        Assert.Equal(KlondikeGame.Deal(new Pcg32(99)).Fingerprint(), KlondikeGame.Deal(new Pcg32(99)).Fingerprint());
        Assert.NotEqual(KlondikeGame.Deal(new Pcg32(99)).Fingerprint(), KlondikeGame.Deal(new Pcg32(100)).Fingerprint());
    }

    [Fact]
    public void FromDeck_rejects_short_or_duplicated_decks()
    {
        Assert.Throws<ArgumentException>(() => KlondikeGame.FromDeck(Deck.Standard52.Skip(1).ToList()));
        var duplicated = Deck.Standard52.ToList();
        duplicated[0] = duplicated[1];
        Assert.Throws<ArgumentException>(() => KlondikeGame.FromDeck(duplicated));
    }

    [Theory]
    [InlineData("AS", "AS", "", "")]       // a card twice
    [InlineData("", "#AS", "", "")]        // face-down waste
    [InlineData("", "", "2S", "")]         // foundation not starting at Ace
    [InlineData("", "", "AS 2H", "")]      // foundation mixing suits
    [InlineData("", "", "", "5H #4S")]     // face-down card on top of a column
    [InlineData("", "", "", "#9C 5H #8D 4S")] // hidden card between face-up cards
    public void FromTable_rejects_impossible_positions(string stock, string waste, string foundation, string column)
    {
        Assert.Throws<ArgumentException>(() => Game(stock, waste, new[] { foundation }, new[] { column }));
    }

    [Fact]
    public void FromTable_rejects_a_face_up_stock()
    {
        var table = Table(stock: "AS");
        table[KlondikePiles.Stock].SetFaceUp(0, true);
        Assert.Throws<ArgumentException>(() => KlondikeGame.FromTable(table));
    }

    [Fact]
    public void FromTable_requires_exactly_the_klondike_piles()
    {
        Assert.Throws<ArgumentException>(() => KlondikeGame.FromTable(new Table(new[] { new PileId("stock") })));
    }

    [Fact]
    public void Options_are_validated()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => KlondikeGame.Deal(new Pcg32(1), new KlondikeOptions { DrawCount = 2 }));
        Assert.Throws<ArgumentOutOfRangeException>(() => KlondikeGame.Deal(new Pcg32(1), new KlondikeOptions { RecycleLimit = -1 }));
        Assert.Throws<ArgumentOutOfRangeException>(() => KlondikeGame.Deal(new Pcg32(1), new KlondikeOptions { AutoCompleteInterval = 0 }));
        Assert.Throws<ArgumentOutOfRangeException>(() => KlondikeGame.Deal(new Pcg32(1), new KlondikeOptions { UndoCapacity = -1 }));
    }

    [Theory]
    [InlineData("s", "stock")]
    [InlineData("Waste", "waste")]
    [InlineData("f4", "f4")]
    [InlineData("t7", "t7")]
    [InlineData("3", "t3")]
    public void Pile_names_parse(string text, string expected)
    {
        Assert.True(KlondikePiles.TryParse(text, out var id));
        Assert.Equal(expected, id.ToString());
    }

    [Theory]
    [InlineData("t8")]
    [InlineData("f0")]
    [InlineData("x")]
    [InlineData("")]
    public void Bad_pile_names_do_not_parse(string text)
    {
        Assert.False(KlondikePiles.TryParse(text, out _));
    }
}
