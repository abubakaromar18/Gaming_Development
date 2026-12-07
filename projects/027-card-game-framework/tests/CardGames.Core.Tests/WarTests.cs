using CardGames.Core.Cards;
using CardGames.Core.Randomness;
using CardGames.Core.War;

namespace CardGames.Core.Tests;

public class WarTests
{
    private static Card[] Cards(string spec) => spec.Split(' ').Select(Card.Parse).ToArray();

    [Fact]
    public void Higher_card_takes_both_and_ace_is_high()
    {
        var game = new WarGame(Cards("AS 3C"), Cards("KD 4C"), new Pcg32(1));

        var round = game.PlayRound();

        Assert.Equal(WarPlayer.A, round.Winner);
        Assert.Equal(0, round.Wars);
        Assert.Equal(3, game.HandA.Count);
        Assert.Equal(1, game.HandB.Count);
        Assert.Equal(14, WarGame.Strength(Card.Parse("AH")));
    }

    [Fact]
    public void A_tie_starts_a_war_with_three_cards_face_down()
    {
        var game = new WarGame(Cards("5C 2C 3C 4C KC"), Cards("5D 2D 3D 4D QD"), new Pcg32(1));

        var round = game.PlayRound();

        Assert.Equal(1, round.Wars);
        Assert.Equal(10, round.PotSize);
        Assert.Equal(Card.Parse("KC"), round.DecidingA);
        Assert.Equal(WarPlayer.A, round.Winner);
        Assert.True(round.EndedGame);
        Assert.Equal(WarPlayer.A, game.Winner);
    }

    [Fact]
    public void A_short_handed_player_keeps_their_last_card_to_flip()
    {
        var game = new WarGame(Cards("5C 9C"), Cards("5D 2D 3D 4D 6D"), new Pcg32(1));

        var round = game.PlayRound();

        Assert.Equal(Card.Parse("9C"), round.DecidingA);
        Assert.Equal(Card.Parse("6D"), round.DecidingB);
        Assert.Equal(WarPlayer.A, round.Winner);
    }

    [Fact]
    public void Running_out_mid_war_loses()
    {
        var game = new WarGame(Cards("5C"), Cards("5D 2D"), new Pcg32(1));

        var round = game.PlayRound();

        Assert.Equal(WarPlayer.B, round.Winner);
        Assert.Equal(WarPlayer.B, game.Winner);
        Assert.Equal(3, game.HandB.Count);
        Assert.Throws<InvalidOperationException>(() => game.PlayRound());
    }

    [Fact]
    public void Every_round_conserves_the_deck_and_a_seed_replays_exactly()
    {
        var game = new WarGame(new Pcg32(5));
        var log = new List<WarRound>();
        while (game.Winner is null && game.Rounds < 2000)
        {
            log.Add(game.PlayRound());
            var all = game.HandA.Concat(game.HandB).ToList();
            Assert.True(all.Count == 52 && all.Distinct().Count() == 52, $"round {game.Rounds} lost a card");
        }

        var replay = new WarGame(new Pcg32(5));
        Assert.All(log, expected => Assert.Equal(expected, replay.PlayRound()));
    }

    [Fact]
    public void Games_finish_thanks_to_shuffled_winnings()
    {
        for (ulong seed = 1; seed <= 20; seed++)
        {
            Assert.NotNull(new WarGame(new Pcg32(seed)).PlayToEnd(20_000));
        }
    }

    [Fact]
    public void Duplicate_cards_are_rejected()
    {
        Assert.Throws<ArgumentException>(() => new WarGame(Cards("AS"), Cards("AS"), new Pcg32(1)));
    }
}
