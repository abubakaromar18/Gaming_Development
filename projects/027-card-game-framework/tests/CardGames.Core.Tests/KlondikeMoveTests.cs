using CardGames.Core.Klondike;
using CardGames.Core.Piles;
using static CardGames.Core.Tests.Layout;

namespace CardGames.Core.Tests;

public class KlondikeMoveTests
{
    private static readonly PileId Waste = KlondikePiles.Waste;
    private static readonly PileId Stock = KlondikePiles.Stock;

    [Fact]
    public void Waste_card_moves_onto_a_matching_column_for_five_points()
    {
        var game = Game(waste: "5H", tableau: new[] { "6S" });

        var result = game.Move(Waste, T(1));

        Assert.True(result.Succeeded);
        Assert.Equal("6S 5H", Codes(game.Column(0)));
        Assert.Equal(5, game.Score);
        Assert.Equal(1, game.Moves);
    }

    [Fact]
    public void Illegal_move_is_rejected_with_a_reason_and_changes_nothing()
    {
        var game = Game(waste: "5H", tableau: new[] { "6D" });
        var before = game.Fingerprint();

        var result = game.Move(Waste, T(1));

        Assert.False(result.Succeeded);
        Assert.Contains("opposite-colour", result.Message);
        Assert.Equal(before, game.Fingerprint());
        Assert.False(game.CanUndo);
    }

    [Fact]
    public void Empty_column_takes_only_a_king()
    {
        Assert.Contains("King", Game(waste: "QH").Move(Waste, T(1)).Message);
        Assert.True(Game(waste: "KH").Move(Waste, T(1)).Succeeded);
    }

    [Fact]
    public void Moving_a_run_reveals_the_card_underneath_for_five_points()
    {
        var game = Game(tableau: new[] { "#9C 8D 7S 6H", "9S" });

        var result = game.Move(T(1), T(2), 3);

        Assert.True(result.Succeeded);
        Assert.Equal("9S 8D 7S 6H", Codes(game.Column(1)));
        Assert.Equal("9C", Codes(game.Column(0)));
        Assert.Equal(5, game.Score);
    }

    [Fact]
    public void A_run_must_be_face_up_and_in_sequence()
    {
        var game = Game(tableau: new[] { "#9C 8D 7S", "9S", "9H 6C" });
        Assert.Contains("face-up run", game.Move(T(1), T(2), 3).Message);
        Assert.Contains("face-up run", game.Move(T(3), T(1), 2).Message);
    }

    [Fact]
    public void Cards_go_home_one_at_a_time_for_ten_points()
    {
        var game = Game(waste: "AH", tableau: new[] { "3S 2H" });

        Assert.True(game.Move(Waste, F(1)).Succeeded);
        Assert.True(game.Move(T(1), F(1)).Succeeded);
        Assert.Contains("Ace", game.Move(T(1), F(2)).Message);
        Assert.Equal(20, game.Score);
        Assert.Equal("AH 2H", Codes(game.Foundation(0)));
    }

    [Fact]
    public void Pulling_a_card_back_from_a_foundation_costs_fifteen_points()
    {
        var game = Game(foundations: new[] { "AH 2H 3H 4H" }, tableau: new[] { "5S" }, score: 100);

        Assert.True(game.Move(F(1), T(1)).Succeeded);
        Assert.Equal(85, game.Score);
    }

    [Fact]
    public void The_score_never_goes_below_zero()
    {
        var game = Game(foundations: new[] { "AH 2H 3H 4H" }, tableau: new[] { "5S" }, score: 10);
        game.Move(F(1), T(1));
        Assert.Equal(0, game.Score);
    }

    [Theory]
    [InlineData("stock", "t1", "drawing")]
    [InlineData("t1", "waste", "can't be placed")]
    [InlineData("t1", "stock", "can't be placed")]
    [InlineData("f1", "f2", "between foundations")]
    [InlineData("t1", "t1", "onto itself")]
    [InlineData("t2", "t1", "empty")]
    [InlineData("waste", "f1", "empty")]
    public void Nonsense_moves_are_explained(string from, string to, string reason)
    {
        var game = Game(stock: "2D", foundations: new[] { "AS" }, tableau: new[] { "KH" });
        KlondikePiles.TryParse(from, out var fromId);
        KlondikePiles.TryParse(to, out var toId);

        Assert.Contains(reason, game.Move(fromId, toId).Message);
    }

    [Fact]
    public void Only_tableau_runs_move_as_a_group()
    {
        var game = Game(waste: "7S 6H", tableau: new[] { "8D" });
        Assert.Contains("one card at a time", game.Move(Waste, T(1), 2).Message);
        Assert.Contains("one card at a time", Game(tableau: new[] { "2S AH" }).Move(T(1), F(1), 2).Message);
    }

    [Fact]
    public void Programmer_errors_throw()
    {
        var game = Game(tableau: new[] { "KH" });
        Assert.Throws<ArgumentException>(() => game.Move(new PileId("nowhere"), T(2)));
        Assert.Throws<ArgumentOutOfRangeException>(() => game.Move(T(1), T(2), 0));
    }

    [Fact]
    public void Draw_one_turns_the_top_stock_card()
    {
        var game = Game(stock: "AC 2C 3C");

        game.Draw();

        Assert.Equal("3C", Codes(game.Waste));
        Assert.Equal(2, game.Stock.Count);
    }

    [Fact]
    public void Draw_three_flips_the_top_three_as_a_group()
    {
        var game = Game(stock: "AC 2C 3C 4C", options: Manual with { DrawCount = 3 });

        game.Draw();

        // The group 2C 3C 4C turned over: what was deepest (2C) ends on top.
        Assert.Equal("4C 3C 2C", Codes(game.Waste));
        Assert.Equal("#AC", Codes(game.Stock));
        game.Draw();
        Assert.Equal("4C 3C 2C AC", Codes(game.Waste));
    }

    [Fact]
    public void Recycling_turns_the_waste_back_into_the_same_stock_order_for_a_penalty()
    {
        var game = Game(stock: "AC 2C 3C", score: 150);
        var freshStock = Codes(game.Stock);
        game.Draw();
        game.Draw();
        game.Draw();

        var result = game.Draw();

        Assert.True(result.Succeeded);
        Assert.Equal(freshStock, Codes(game.Stock));
        Assert.True(game.Waste.IsEmpty);
        Assert.Equal(50, game.Score);
        Assert.Equal(1, game.Recycles);
    }

    [Fact]
    public void Recycle_limit_is_enforced()
    {
        var game = Game(waste: "AC", options: Manual with { RecycleLimit = 1 });

        Assert.True(game.Draw().Succeeded); // recycle
        Assert.True(game.Draw().Succeeded); // draw AC again
        Assert.False(game.CanRecycle);
        Assert.Contains("No redeals left", game.Draw().Message);
        Assert.DoesNotContain(KlondikeMove.Recycle, game.LegalMoves());
    }

    [Fact]
    public void Nothing_to_draw_is_rejected()
    {
        Assert.Contains("both empty", Game(tableau: new[] { "KH" }).Draw().Message);
    }

    [Fact]
    public void Apply_executes_move_data()
    {
        var game = Game(stock: "9C", waste: "5H", tableau: new[] { "6S" });
        Assert.True(game.Apply(KlondikeMove.Transfer(Waste, T(1))).Succeeded);
        Assert.True(game.Apply(KlondikeMove.Draw).Succeeded);
        Assert.Equal("9C", Codes(game.Waste));
    }

    [Fact]
    public void Legal_moves_list_every_option_and_only_legal_ones()
    {
        var game = Game(stock: "2D", waste: "5H", tableau: new[] { "6S", "6C 5D", "KD" });

        var moves = game.LegalMoves().Select(m => m.ToString()).ToList();

        Assert.Contains("draw", moves);
        Assert.Contains("waste → t1", moves);
        Assert.Contains("t2 → t1", moves);
        Assert.Contains("t3 → t4", moves); // legal, if pointless: hints filter those out
        Assert.Equal(7, moves.Count);      // draw, waste → t1, t2 → t1, KD to each of 4 empty columns
        Assert.All(game.LegalMoves(), move =>
        {
            var copy = Game(stock: "2D", waste: "5H", tableau: new[] { "6S", "6C 5D", "KD" });
            Assert.True(copy.Apply(move).Succeeded);
        });
    }
}
