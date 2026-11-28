using SaveFiles.Core.Storage;
using SaveFiles.Core.Tests.Doubles;

namespace SaveFiles.Core.Tests;

/// <summary>
/// The core guarantee, checked exhaustively: kill the process at every possible step of a
/// save (every byte of the temp file, between and after every rename) and reboot. The
/// slot must then load either the old game or the new one. Never neither, never a mix.
/// </summary>
public class CrashSafetyTests
{
    private const string Slot = "hero";

    private static (int CrashPoints, List<LoadResult> Results) CrashEverywhere(Action<SaveService> prepare, long newGold, bool keepBackup = true)
    {
        var results = new List<LoadResult>();
        for (var step = 0; ; step++)
        {
            var disk = new InMemoryFileSystem();
            prepare(Services.Over(disk, keepBackup));
            var crashing = new CrashingFileSystem(disk, step);
            try
            {
                Services.Over(crashing, keepBackup).Save(Slot, Games.Sample(gold: newGold));
            }
            catch (SimulatedCrash)
            {
                results.Add(Services.Over(disk, keepBackup).Load(Slot));
                continue;
            }
            // The save finished without reaching the crash step: every step has been tried.
            return (step, results);
        }
    }

    [Fact]
    public void A_crash_at_any_step_of_an_overwrite_leaves_the_old_or_new_game()
    {
        var (points, results) = CrashEverywhere(s => s.Save(Slot, Games.Sample(gold: 1)), newGold: 2);

        // n + 1 prefixes of the temp file, plus the two renames of the backup rotation.
        Assert.Equal(Services.Codec().Encode(Games.Sample(gold: 2)).Length + 3, points);
        Assert.All(results, r =>
        {
            Assert.True(r.Succeeded, $"{r.Status}: {string.Join("; ", r.Problems.Select(p => p.Detail))}");
            Assert.True(r.Save!.Game.Wallet.Gold is 1 or 2);
        });
        // The crash between the two renames (backup written, main not yet back) must recover from the backup.
        Assert.Contains(results, r => r.Status == LoadStatus.RecoveredFromBackup);
    }

    [Fact]
    public void A_crash_during_the_first_ever_save_leaves_no_save_or_the_new_one()
    {
        var (_, results) = CrashEverywhere(_ => { }, newGold: 2);
        Assert.All(results, r => Assert.True(
            r.Status == LoadStatus.NotFound || r.Save?.Game.Wallet.Gold == 2,
            $"{r.Status}: {string.Join("; ", r.Problems.Select(p => p.Detail))}"));
    }

    [Fact]
    public void A_crash_while_a_backup_already_exists_never_loses_both_copies()
    {
        var (_, results) = CrashEverywhere(s =>
        {
            s.Save(Slot, Games.Sample(gold: 1));
            s.Save(Slot, Games.Sample(gold: 5));
        }, newGold: 9);
        Assert.All(results, r => Assert.True(r.Save?.Game.Wallet.Gold is 1 or 5 or 9, r.Status.ToString()));
    }

    [Fact]
    public void Without_a_backup_the_atomic_rename_alone_still_protects_the_old_game()
    {
        var (_, results) = CrashEverywhere(s => s.Save(Slot, Games.Sample(gold: 1)), newGold: 2, keepBackup: false);
        Assert.All(results, r => Assert.True(r.Save?.Game.Wallet.Gold is 1 or 2, r.Status.ToString()));
    }

    [Fact]
    public void Writing_in_place_would_not_survive_the_same_crashes()
    {
        // The control experiment: the naive approach (truncate and rewrite slot.sav directly)
        // fails this test suite's guarantee for almost every crash point.
        var disk = new InMemoryFileSystem();
        var service = Services.Over(disk, keepBackup: false);
        service.Save(Slot, Games.Sample(gold: 1));
        var main = service.PathsFor(Slot).Main;
        var bytes = Services.Codec().Encode(Games.Sample(gold: 2));

        var lost = 0;
        for (var step = 0; step < bytes.Length; step++)
        {
            try
            {
                new CrashingFileSystem(disk, step).WriteAllBytesDurable(main, bytes);
            }
            catch (SimulatedCrash)
            {
                lost += service.Load(Slot).Succeeded ? 0 : 1;
            }
        }
        Assert.Equal(bytes.Length, lost);
    }
}
