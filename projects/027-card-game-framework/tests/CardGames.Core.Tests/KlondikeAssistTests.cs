using CardGames.Core.Cards;
using CardGames.Core.Klondike;
using static CardGames.Core.Tests.Layout;

namespace CardGames.Core.Tests;

/// <summary>Undo, auto-move, auto-complete and hints: the features that make a solitaire game pleasant.</summary>
public class KlondikeAssistTests
{
    private static readonly KlondikeOptions Auto = Manual with { AutoMoveSafeCards = true };

    /// <summary>Five cards left, all visible: auto-complete territory.</summary>
    private static KlondikeGame Endgame(KlondikeOptions? options = null) => Game(
        foundations: new[]
        {
            BuiltUpTo(Suit.Clubs, Rank.King),
            BuiltUpTo(Suit.Diamonds, Rank.King),
            BuiltUpTo(Suit.Spades, Rank.Jack),
            BuiltUpTo(Suit.Hearts, Rank.Ten),
        },
        tableau: new[] { "KH QS JH", "KS", "QH" },
        options: options);

    [Fact]
    public void Undo_hides_the_revealed_card_and_restores_the_score()
    {
        var game = Game(tableau: new[] { "#9C 8D", "9S" });
        var before = game.Fingerprint();
        game.Move(T(1), T(2));

        Assert.True(game.Undo());

        Assert.Equal(before, game.Fingerprint());
        Assert.Equal("#9C 8D", Codes(game.Column(0)));
        Assert.Equal(0, game.Score);
        Assert.True(game.CanRedo);
    }

    [Fact]
    public void Redo_replays_and_a_new_move_discards_it()
    {
        var game = Game(stock: "2C 3C", tableau: new[] { "#9C 8D", "9S" });
        game.Move(T(1), T(2));
        var after = game.Fingerprint();
        game.Undo();

        Assert.True(game.Redo());
        Assert.Equal(after, game.Fingerprint());

        game.Undo();
        game.Draw();
        Assert.False(game.CanRedo);
        Assert.False(game.Redo());
    }

    [Fact]
    public void Undoing_a_clamped_penalty_restores_the_exact_score()
    {
        var game = Game(foundations: new[] { "AH 2H 3H 4H" }, tableau: new[] { "5S" }, score: 10);
        game.Move(F(1), T(1));
        game.Undo();
        Assert.Equal(10, game.Score);
    }

    [Fact]
    public void Safe_auto_moves_belong_to_the_turn_that_caused_them()
    {
        var game = Game(stock: "AH", options: Auto);

        var result = game.Draw();

        Assert.Contains("+1 auto", result.Message);
        Assert.Equal("AH", Codes(game.Foundation(0)));
        Assert.True(game.Undo());
        Assert.Equal("#AH", Codes(game.Stock));
        Assert.True(game.Foundation(0).IsEmpty);
        Assert.False(game.CanUndo);
    }

    [Fact]
    public void Auto_move_holds_back_a_card_a_lower_opposite_colour_card_may_still_need()
    {
        var foundations = new[] { BuiltUpTo(Suit.Hearts, Rank.Four), BuiltUpTo(Suit.Clubs, Rank.Three) };
        var early = Game(stock: "9D", foundations: foundations, tableau: new[] { "5H" }, options: Auto);
        early.Draw();
        Assert.Equal("5H", Codes(early.Column(0)));

        var late = Game(
            stock: "9D",
            foundations: new[] { BuiltUpTo(Suit.Hearts, Rank.Four), BuiltUpTo(Suit.Clubs, Rank.Four), BuiltUpTo(Suit.Spades, Rank.Four) },
            tableau: new[] { "5H" },
            options: Auto);
        late.Draw();
        Assert.True(late.Column(0).IsEmpty);
    }

    [Fact]
    public void Undo_capacity_limits_how_far_back_you_can_go()
    {
        var game = Game(stock: "2C 3C 4C", options: Manual with { UndoCapacity = 2 });
        game.Draw();
        game.Draw();
        game.Draw();

        Assert.True(game.Undo());
        Assert.True(game.Undo());
        Assert.False(game.Undo());
        Assert.Equal("4C", Codes(game.Waste));
    }

    [Fact]
    public void Double_click_prefers_the_foundation()
    {
        var game = Game(tableau: new[] { "AS" });
        Assert.True(game.AutoMove(T(1)).Succeeded);
        Assert.Equal("AS", Codes(game.Foundation(0)));
    }

    [Fact]
    public void Double_click_moves_the_longest_run_that_fits()
    {
        var game = Game(tableau: new[] { "#2C 8D 7S", "9C" });

        Assert.True(game.AutoMove(T(1)).Succeeded);

        Assert.Equal("9C 8D 7S", Codes(game.Column(1)));
        Assert.Equal("2C", Codes(game.Column(0)));
    }

    [Fact]
    public void Double_click_ignores_moves_that_change_nothing()
    {
        var game = Game(tableau: new[] { "KH" });
        Assert.Contains("No move", game.AutoMove(T(1)).Message);
        Assert.False(game.AutoMove(KlondikePiles.Stock).Succeeded);
    }

    [Fact]
    public void Auto_complete_is_offered_only_when_nothing_is_hidden()
    {
        Assert.True(Endgame().CanAutoComplete);
        Assert.False(Game(tableau: new[] { "#2C 8D" }).CanAutoComplete);
        Assert.False(Game(stock: "2C", tableau: new[] { "8D" }).StartAutoComplete());
    }

    [Fact]
    public void Auto_complete_plays_one_card_per_interval_lowest_first()
    {
        var game = Endgame();
        Assert.True(game.StartAutoComplete());

        game.Update(0.05);
        Assert.Equal(3, game.Column(0).Count);

        game.Update(0.03); // 0.08 s accumulated: the first card flies
        Assert.Equal("KH QS", Codes(game.Column(0)));
        Assert.Equal(Card.Parse("JH"), game.Foundation(3).Top!.Value.Card);

        game.Update(10);
        Assert.True(game.IsWon);
        Assert.False(game.IsAutoCompleting);
    }

    [Fact]
    public void Auto_complete_is_frame_rate_independent()
    {
        var oneBigStep = Endgame();
        oneBigStep.StartAutoComplete();
        oneBigStep.Update(0.2);

        var manySmallSteps = Endgame();
        manySmallSteps.StartAutoComplete();
        for (var i = 0; i < 20; i++)
        {
            manySmallSteps.Update(0.01);
        }

        Assert.Equal(oneBigStep.Fingerprint(), manySmallSteps.Fingerprint());
        Assert.Equal(2, oneBigStep.Moves); // cards fly at 0.08 s and 0.16 s
    }

    [Fact]
    public void Undo_cancels_auto_complete_and_each_card_is_its_own_turn()
    {
        var game = Endgame();
        game.StartAutoComplete();
        game.Update(0.25);
        var flown = game.Moves;

        Assert.True(game.Undo());

        Assert.False(game.IsAutoCompleting);
        Assert.Equal(flown - 1, game.Moves);
    }

    [Fact]
    public void Time_advances_only_through_Update_and_stops_at_the_win()
    {
        var game = Endgame();
        game.Update(1.5);
        Assert.Equal(1.5, game.ElapsedSeconds, 9);

        game.StartAutoComplete();
        game.Update(5);
        game.Update(100);
        Assert.Equal(6.5, game.ElapsedSeconds, 9);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void Update_rejects_invalid_time_steps(double dt)
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => Endgame().Update(dt));
    }

    [Fact]
    public void Hint_prefers_sending_cards_home()
    {
        var game = Game(waste: "5H", tableau: new[] { "6S", "AD" });
        Assert.Equal("t2 → f1", game.Hint().ToString());
    }

    [Fact]
    public void Hint_prefers_revealing_a_hidden_card_over_drawing()
    {
        var game = Game(stock: "2C", tableau: new[] { "#9C 8D", "9S" });
        Assert.Equal(KlondikeMove.Transfer(T(1), T(2)), game.Hint());
    }

    [Fact]
    public void Hint_draws_when_nothing_better_exists_and_gives_up_when_nothing_helps()
    {
        Assert.Equal(KlondikeMove.Draw, Game(stock: "2C", tableau: new[] { "KH" }).Hint());
        Assert.Null(Game(tableau: new[] { "KH" }).Hint());
        Assert.Null(Game(foundations: new[] { "AH 2H 3H 4H" }, tableau: new[] { "5S" }).Hint());
    }

    [Fact]
    public void Hint_empties_a_column_only_when_a_king_is_waiting_for_it()
    {
        // Every column is in use; the only legal move is 8D onto 9S, which empties t1.
        var columns = new[] { "8D", "9S", "#2C 3D", "#2S 3H", "#4C 5D", "#4S 5H", "#6C 7D" };
        Assert.Null(Game(tableau: columns).Hint());
        Assert.Equal(KlondikeMove.Transfer(T(1), T(2)), Game(waste: "KC", tableau: columns).Hint());

        // With a column already free, emptying another is pointless: play the King instead.
        Assert.Equal(KlondikeMove.Transfer(KlondikePiles.Waste, T(3)), Game(waste: "KC", tableau: new[] { "8D", "9S" }).Hint());
    }
}
