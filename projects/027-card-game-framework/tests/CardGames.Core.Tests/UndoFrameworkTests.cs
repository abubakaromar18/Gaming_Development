using CardGames.Core.Piles;
using CardGames.Core.Undo;

namespace CardGames.Core.Tests;

public class UndoFrameworkTests
{
    private static readonly PileId A = new("a");
    private static readonly PileId B = new("b");

    private static Table TableWith(string a, string b = "")
    {
        var table = new Table(new[] { A, B });
        table[A].PushRange(Layout.Cards(a));
        table[B].PushRange(Layout.Cards(b));
        return table;
    }

    [Fact]
    public void DealStep_turns_cards_over_one_at_a_time_and_reverts_faces_exactly()
    {
        var table = TableWith("#AS 2S #3S");
        var before = table.Fingerprint();
        var deal = new DealStep(A, B, 2, faceUp: true);

        deal.Apply(table);
        Assert.Equal("#AS", Layout.Codes(table[A]));
        Assert.Equal("3S 2S", Layout.Codes(table[B]));

        deal.Revert(table);
        Assert.Equal(before, table.Fingerprint());
    }

    [Fact]
    public void CounterStep_clamps_at_the_floor_and_undoes_only_what_it_applied()
    {
        var table = TableWith("");
        table.SetCounter("score", 10);
        var penalty = new CounterStep("score", -15, floor: 0);

        penalty.Apply(table);
        Assert.Equal(0, table.Counter("score"));

        penalty.Revert(table);
        Assert.Equal(10, table.Counter("score"));
    }

    [Fact]
    public void Steps_cannot_be_reverted_before_being_applied()
    {
        Assert.Throws<InvalidOperationException>(() => new CounterStep("x", 1).Revert(TableWith("")));
        Assert.Throws<InvalidOperationException>(() => new DealStep(A, B, 1, true).Revert(TableWith("AS")));
        Assert.Throws<InvalidOperationException>(() => new FlipTopStep(B).Apply(TableWith("AS")));
    }

    [Fact]
    public void Recorder_rolls_back_a_turn_that_fails_halfway()
    {
        var table = TableWith("AS 2S", "#KD");
        var before = table.Fingerprint();
        var recorder = new TurnRecorder(table);

        recorder.Do(new MoveStep(A, B, 1));
        recorder.Do(new CounterStep("score", 5));
        Assert.Throws<InvalidOperationException>(() => recorder.Do(new DealStep(A, B, 9, true)));
        recorder.Rollback();

        Assert.Equal(before, table.Fingerprint());
        Assert.False(recorder.HasSteps);
    }

    [Fact]
    public void History_undoes_and_redoes_whole_turns()
    {
        var table = TableWith("AS 2S 3S");
        var history = new UndoHistory();
        var start = table.Fingerprint();

        var recorder = new TurnRecorder(table);
        recorder.Do(new MoveStep(A, B, 2));
        recorder.Do(new FlipTopStep(B));
        history.Record(recorder.Commit("two steps"));
        var after = table.Fingerprint();

        Assert.Equal("two steps", history.Undo(table)!.Label);
        Assert.Equal(start, table.Fingerprint());
        Assert.NotNull(history.Redo(table));
        Assert.Equal(after, table.Fingerprint());
        Assert.Null(history.Redo(table));
    }

    [Fact]
    public void Recording_a_new_turn_discards_the_redo_stack()
    {
        var table = TableWith("AS 2S 3S");
        var history = new UndoHistory();
        history.Record(RecordStep(table, new MoveStep(A, B, 1)));
        history.Undo(table);
        Assert.True(history.CanRedo);

        history.Record(RecordStep(table, new MoveStep(A, B, 2)));

        Assert.False(history.CanRedo);
    }

    [Fact]
    public void Capacity_drops_the_oldest_turns()
    {
        var table = TableWith("AS 2S 3S");
        var history = new UndoHistory(capacity: 2);
        for (var i = 0; i < 3; i++)
        {
            history.Record(RecordStep(table, new MoveStep(A, B, 1)));
        }

        Assert.Equal(2, history.UndoCount);
        history.Undo(table);
        history.Undo(table);
        Assert.Null(history.Undo(table));
        Assert.Equal("AS 2S", Layout.Codes(table[A])); // the first move can no longer be undone
    }

    private static Turn RecordStep(Table table, ITableStep step)
    {
        var recorder = new TurnRecorder(table);
        recorder.Do(step);
        return recorder.Commit(step.ToString()!);
    }
}
