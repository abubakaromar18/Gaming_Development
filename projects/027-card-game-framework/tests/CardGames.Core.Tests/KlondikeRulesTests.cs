using CardGames.Core.Cards;
using CardGames.Core.Klondike;
using CardGames.Core.Piles;

namespace CardGames.Core.Tests;

public class KlondikeRulesTests
{
    private static PileCard Up(string code) => new(Card.Parse(code), true);

    [Theory]
    [InlineData("5H", "6S", true)]
    [InlineData("5H", "6C", true)]
    [InlineData("5H", "6D", false)] // same colour
    [InlineData("5H", "7S", false)] // gap in rank
    [InlineData("7H", "6S", false)] // building upward
    public void Tableau_builds_down_in_alternating_colours(string moving, string target, bool allowed)
    {
        Assert.Equal(allowed, KlondikeRules.CanStackOnTableau(Card.Parse(moving), Up(target)));
    }

    [Fact]
    public void Only_a_king_fills_an_empty_column_and_nothing_goes_on_a_hidden_card()
    {
        Assert.True(KlondikeRules.CanStackOnTableau(Card.Parse("KD"), null));
        Assert.False(KlondikeRules.CanStackOnTableau(Card.Parse("QD"), null));
        Assert.False(KlondikeRules.CanStackOnTableau(Card.Parse("5H"), new PileCard(Card.Parse("6S"), false)));
    }

    [Theory]
    [InlineData("AS", null, true)]
    [InlineData("2S", null, false)]
    [InlineData("2S", "AS", true)]
    [InlineData("2H", "AS", false)]
    [InlineData("3S", "AS", false)]
    public void Foundations_build_up_by_suit_from_the_ace(string card, string? top, bool allowed)
    {
        Assert.Equal(allowed, KlondikeRules.CanPlaceOnFoundation(Card.Parse(card), top is null ? null : Up(top)));
    }

    [Fact]
    public void A_movable_run_is_face_up_descending_and_alternating()
    {
        var pile = new Pile(new PileId("t", 0));
        pile.PushRange(Layout.Cards("#KC 9H 8S 7D 7C"));

        Assert.True(KlondikeRules.IsMovableRun(pile, 4));
        Assert.False(KlondikeRules.IsMovableRun(pile, 1)); // 7C does not go on 7D
        Assert.False(KlondikeRules.IsMovableRun(pile, 0)); // face down
        Assert.False(KlondikeRules.IsMovableRun(pile, 5));
    }

    [Theory]
    [InlineData("2H", 0, true)]  // twos are always safe
    [InlineData("5H", 4, true)]  // both black foundations at 4: no black 4 can need the 5H
    [InlineData("5H", 3, false)] // a black 4 is still out and might want to go on it
    public void Safe_auto_move_waits_for_the_opposite_colour(string card, int blackHeight, bool safe)
    {
        int Height(Suit suit) => suit is Suit.Clubs or Suit.Spades ? blackHeight : 0;
        Assert.Equal(safe, KlondikeRules.IsSafeToAutoMove(Card.Parse(card), Height));
    }
}
