using CardGames.Core.Klondike;
using CardGames.Core.Randomness;

namespace CardGames.Core.Tests;

/// <summary>
/// Randomised play across many seeded deals: invariants must hold after every action, and
/// undoing everything must land exactly on the opening deal. Seeds make any failure replayable.
/// </summary>
public class KlondikePropertyTests
{
    private const int Deals = 40;
    private const int ActionsPerDeal = 200;

    [Fact]
    public void Random_play_keeps_the_table_valid_and_undo_returns_to_the_deal()
    {
        for (ulong seed = 1; seed <= Deals; seed++)
        {
            var game = KlondikeGame.Deal(new Pcg32(seed), new KlondikeOptions { DrawCount = seed % 2 == 0 ? 3 : 1 });
            var opening = game.Fingerprint();
            var chooser = new Pcg32(seed, stream: 7);

            var played = 0;
            for (; played < ActionsPerDeal; played++)
            {
                var moves = game.LegalMoves();
                if (moves.Count == 0)
                {
                    break;
                }
                var move = moves[chooser.NextInt(moves.Count)];
                var result = game.Apply(move);
                Assert.True(result.Succeeded, $"seed {seed}: legal move {move} was rejected: {result.Message}");
                AssertValid(game, seed);
            }
            var final = game.Fingerprint();

            var undone = 0;
            while (game.Undo())
            {
                undone++;
            }
            Assert.Equal(played, undone);
            Assert.Equal(opening, game.Fingerprint());

            while (game.Redo())
            {
            }
            Assert.Equal(final, game.Fingerprint());
        }
    }

    /// <summary>Rebuilding the position through FromTable runs every structural check the game has.</summary>
    private static void AssertValid(KlondikeGame game, ulong seed)
    {
        var cards = KlondikePiles.All.SelectMany(id => game.Pile(id)).Select(c => c.Card).ToList();
        Assert.True(cards.Count == 52 && cards.Distinct().Count() == 52, $"seed {seed}: cards were lost or duplicated");
        Assert.True(game.Score >= 0, $"seed {seed}: negative score");

        var copy = KlondikePiles.CreateTable();
        foreach (var id in KlondikePiles.All)
        {
            copy[id].PushRange(game.Pile(id));
        }
        KlondikeGame.FromTable(copy);
        foreach (var id in KlondikePiles.Tableau)
        {
            var column = game.Pile(id);
            if (!column.IsEmpty)
            {
                Assert.True(KlondikeRules.IsMovableRun(column, column.FaceUpStart), $"seed {seed}: {id} has a broken run");
            }
        }
    }

    [Fact]
    public void The_hint_bot_is_deterministic_and_always_terminates()
    {
        var wins = 0;
        for (ulong seed = 1; seed <= 100; seed++)
        {
            var first = KlondikeBot.Play(KlondikeGame.Deal(new Pcg32(seed)));
            var second = KlondikeBot.Play(KlondikeGame.Deal(new Pcg32(seed)));
            Assert.Equal(first, second);
            Assert.True(first.Actions < 1000, $"seed {seed} took {first.Actions} actions");
            wins += first.Won ? 1 : 0;
        }
        // Greedy play wins roughly a third of draw-one deals; this guards against regressions.
        Assert.InRange(wins, 20, 60);
    }

    [Fact]
    public void A_won_game_has_every_card_home()
    {
        var game = KlondikeGame.Deal(new Pcg32(4));
        var result = KlondikeBot.Play(game);

        Assert.True(result.Won);
        Assert.True(game.IsWon);
        Assert.All(Enumerable.Range(0, 4), i => Assert.Equal(13, game.Foundation(i).Count));
        Assert.False(game.CanAutoComplete);
    }
}
