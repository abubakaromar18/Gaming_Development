using CardGames.Core.Cards;
using CardGames.Core.Piles;

namespace CardGames.Core.Tests;

public class PileAndHandTests
{
    private static Pile PileOf(string spec)
    {
        var pile = new Pile(new PileId("test"));
        pile.PushRange(Layout.Cards(spec));
        return pile;
    }

    [Fact]
    public void PopRange_returns_cards_bottom_to_top_so_PushRange_preserves_order()
    {
        var source = PileOf("#KC 9H 8S 7D");
        var target = new Pile(new PileId("other"));

        target.PushRange(source.PopRange(3));

        Assert.Equal("#KC", Layout.Codes(source));
        Assert.Equal("9H 8S 7D", Layout.Codes(target));
    }

    [Fact]
    public void Top_and_FaceUpStart_describe_the_visible_block()
    {
        var pile = PileOf("#KC #2D 9H 8S");
        Assert.Equal(new PileCard(Card.Parse("8S"), true), pile.Top);
        Assert.Equal(2, pile.FaceUpStart);

        var empty = PileOf("");
        Assert.Null(empty.Top);
        Assert.Equal(0, empty.FaceUpStart);
        Assert.Equal(1, PileOf("#AS").FaceUpStart);
    }

    [Fact]
    public void Pop_and_PopRange_refuse_to_take_more_than_the_pile_holds()
    {
        Assert.Throws<InvalidOperationException>(() => PileOf("").Pop());
        Assert.Throws<ArgumentOutOfRangeException>(() => PileOf("AS").PopRange(2));
    }

    [Fact]
    public void Pile_ids_print_one_based()
    {
        Assert.Equal("t3", new PileId("t", 2).ToString());
        Assert.Equal("stock", new PileId("stock").ToString());
    }

    [Fact]
    public void Hand_draws_from_the_front_and_collects_at_the_back()
    {
        var hand = new Hand(new[] { Card.Parse("AS"), Card.Parse("2S") });
        hand.AddRange(new[] { Card.Parse("3S") });

        Assert.Equal(Card.Parse("AS"), hand.TakeFirst());
        Assert.Equal(new[] { Card.Parse("2S"), Card.Parse("3S") }, hand.ToArray());
    }

    [Fact]
    public void Hand_plays_specific_cards_and_sorts_by_suit_then_rank()
    {
        var hand = new Hand(new[] { Card.Parse("KS"), Card.Parse("2H"), Card.Parse("AH"), Card.Parse("5C") });

        Assert.True(hand.Remove(Card.Parse("KS")));
        Assert.False(hand.Remove(Card.Parse("KS")));
        hand.Sort();

        Assert.Equal("5C AH 2H", hand.ToString());
    }

    [Fact]
    public void Empty_hand_cannot_play()
    {
        Assert.Throws<InvalidOperationException>(() => new Hand().TakeFirst());
    }

    [Fact]
    public void Table_rejects_duplicate_piles_and_unknown_ids()
    {
        Assert.Throws<ArgumentException>(() => new Table(new[] { new PileId("a"), new PileId("a") }));
        var table = new Table(new[] { new PileId("a") });
        Assert.Throws<KeyNotFoundException>(() => _ = table[new PileId("b")]);
        Assert.Equal(0, table.Counter("missing"));
    }
}
