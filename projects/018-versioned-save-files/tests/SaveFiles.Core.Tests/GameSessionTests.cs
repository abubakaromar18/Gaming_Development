using SaveFiles.Core.Game;
using SaveFiles.Core.Randomness;
using SaveFiles.Core.Schema;
using SaveFiles.Core.Storage;
using SaveFiles.Core.Tests.Doubles;

namespace SaveFiles.Core.Tests;

public class GameSessionTests
{
    [Fact]
    public void The_same_seed_produces_byte_identical_saves()
    {
        Assert.Equal(Games.Canonical(Games.Played(42, 300)), Games.Canonical(Games.Played(42, 300)));
        Assert.NotEqual(Games.Canonical(Games.Played(42, 300)), Games.Canonical(Games.Played(43, 300)));
    }

    [Fact]
    public void Encounters_follow_play_time_not_frame_rate()
    {
        var smooth = new GameSession("A", new Pcg32(1));
        var choppy = new GameSession("A", new Pcg32(1));
        for (var i = 0; i < 600; i++) smooth.Update(0.1);
        for (var i = 0; i < 6; i++) choppy.Update(10);
        Assert.Equal(15, smooth.Encounters);
        Assert.Equal(15, choppy.Encounters);
        Assert.Equal(60.0, choppy.PlaytimeSeconds, 9);
    }

    [Fact]
    public void Xp_curve_levels_up_at_the_documented_thresholds()
    {
        Assert.Equal(new long[] { 100, 300, 600, 1000 }, new[] { 1, 2, 3, 4 }.Select(GameSession.XpForNextLevel).ToArray());
        var session = new GameSession("A", new Pcg32(1), new SessionTuning { EncounterInterval = 1, XpPerEncounter = 100 });
        session.Update(1);
        Assert.Equal(2, session.Level);
        session.Update(2);
        Assert.Equal(3, session.Level);
    }

    [Fact]
    public void Level_never_passes_the_schema_cap()
    {
        var session = new GameSession("A", new Pcg32(1), new SessionTuning { EncounterInterval = 1, XpPerEncounter = 1_000_000 });
        session.Update(10);
        Assert.Equal(SaveSerializer.MaxLevel, session.Level);
    }

    [Fact]
    public void Restoring_a_snapshot_preserves_all_saved_state()
    {
        var game = Games.Played(5, 400);
        var restored = GameSession.FromSave(game, new Pcg32(99)).Snapshot();
        Assert.Equal(Games.Canonical(game), Games.Canonical(restored));
    }

    [Fact]
    public void Play_save_load_continue_keeps_accumulating_progress()
    {
        var service = Services.Over(new InMemoryFileSystem());
        var session = new GameSession("Ada", new Pcg32(3));
        for (var i = 0; i < 3; i++)
        {
            for (var f = 0; f < 600; f++) session.Update(1.0 / 60);
            service.Save("hero", session.Snapshot());
            session = GameSession.FromSave(service.Load("hero").Save!.Game, new Pcg32((ulong)i));
        }
        Assert.Equal(30.0, session.PlaytimeSeconds, 6);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void Bad_dt_is_rejected(double dt) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new GameSession("A", new Pcg32(1)).Update(dt));

    [Fact]
    public void Bad_tuning_and_names_are_rejected()
    {
        Assert.Throws<ArgumentException>(() => new GameSession("A", new Pcg32(1), new SessionTuning { EncounterInterval = 0 }));
        Assert.Throws<ArgumentException>(() => new GameSession(" ", new Pcg32(1)));
    }

    [Fact]
    public void Stress_long_random_sessions_always_produce_loadable_saves()
    {
        // 200 seeded sessions of up to two hours each, saved and loaded through the full
        // codec: the game must never produce a state the schema rejects.
        var codec = Services.Codec();
        for (ulong seed = 0; seed < 200; seed++)
        {
            var seconds = 60 + (double)(seed * 37 % 7200);
            var game = Games.Played(seed, seconds, dt: 0.5);
            var back = codec.Decode(codec.Encode(game)).Game;
            Assert.Equal(Games.Canonical(game), Games.Canonical(back));
        }
    }
}
