using SaveFiles.Core.Format;
using SaveFiles.Core.Schema;
using SaveFiles.Core.Storage;
using SaveFiles.Core.Tests.Doubles;

namespace SaveFiles.Core.Tests;

public class SaveServiceTests
{
    private readonly InMemoryFileSystem _disk = new();

    private SlotPaths Paths => Services.Over(_disk).PathsFor("hero");

    [Fact]
    public void Save_then_load_returns_the_same_game()
    {
        var service = Services.Over(_disk);
        service.Save("hero", Games.Sample());
        var result = service.Load("hero");
        Assert.Equal(LoadStatus.Loaded, result.Status);
        Assert.Equal(Paths.Main, result.LoadedFrom);
        Assert.Equal(Games.Canonical(Games.Sample()), Games.Canonical(result.Save!.Game));
        Assert.Empty(result.Problems);
    }

    [Fact]
    public void A_missing_slot_is_not_found_rather_than_an_error()
    {
        var result = Services.Over(_disk).Load("hero");
        Assert.Equal(LoadStatus.NotFound, result.Status);
        Assert.False(result.Succeeded);
        Assert.All(result.Problems, p => Assert.Equal(SaveProblem.Missing, p.Problem));
    }

    [Fact]
    public void The_first_save_creates_no_backup_and_leaves_no_temp_file()
    {
        Services.Over(_disk).Save("hero", Games.Sample());
        Assert.Equal(new[] { Paths.Main }, _disk.Paths.ToArray());
    }

    [Fact]
    public void The_second_save_rotates_the_first_into_the_backup()
    {
        var service = Services.Over(_disk);
        service.Save("hero", Games.Sample(gold: 1));
        service.Save("hero", Games.Sample(gold: 2));
        Assert.Equal(2, Services.Codec().Decode(_disk.ReadAllBytes(Paths.Main)).Game.Wallet.Gold);
        Assert.Equal(1, Services.Codec().Decode(_disk.ReadAllBytes(Paths.Backup)).Game.Wallet.Gold);
        Assert.False(_disk.FileExists(Paths.Temp));
    }

    [Fact]
    public void A_corrupt_main_file_falls_back_to_the_backup_and_says_why()
    {
        var service = Services.Over(_disk);
        service.Save("hero", Games.Sample(gold: 1));
        service.Save("hero", Games.Sample(gold: 2));
        _disk.Mutate(Paths.Main, bytes => bytes[^3] ^= 0x01);

        var result = service.Load("hero");
        Assert.Equal(LoadStatus.RecoveredFromBackup, result.Status);
        Assert.Equal(1, result.Save!.Game.Wallet.Gold);
        var problem = Assert.Single(result.Problems);
        Assert.Equal(SaveProblem.Corrupt, problem.Problem);
        Assert.Contains("Checksum", problem.Detail);
    }

    [Fact]
    public void Saving_over_a_corrupt_main_file_keeps_the_good_backup()
    {
        var service = Services.Over(_disk);
        service.Save("hero", Games.Sample(gold: 1));
        service.Save("hero", Games.Sample(gold: 2));
        _disk.Truncate(Paths.Main, 10);

        service.Save("hero", Games.Sample(gold: 3));

        Assert.Equal(3, service.Load("hero").Save!.Game.Wallet.Gold);
        Assert.Equal(1, Services.Codec().Decode(_disk.ReadAllBytes(Paths.Backup)).Game.Wallet.Gold);
    }

    [Fact]
    public void Both_files_bad_is_unrecoverable_with_a_reason_for_each()
    {
        _disk.Put(Paths.Main, [1, 2, 3]);
        _disk.Put(Paths.Backup, SaveContainer.Encode(SaveSchema.CurrentVersion + 3, "{}"u8));

        var result = Services.Over(_disk).Load("hero");
        Assert.Equal(LoadStatus.Unrecoverable, result.Status);
        Assert.Equal(new[] { SaveProblem.Corrupt, SaveProblem.FutureVersion }, result.Problems.Select(p => p.Problem).ToArray());
    }

    [Fact]
    public void An_old_save_is_migrated_on_load_and_rewritten_at_the_current_version_on_save()
    {
        _disk.Put(Paths.Main, Golden.File(1, Golden.V1));
        var service = Services.Over(_disk);

        var loaded = service.Load("hero");
        Assert.Equal(1, loaded.Save!.SourceVersion);
        Assert.True(loaded.Save.WasMigrated);

        service.Save("hero", loaded.Save.Game);
        Assert.Equal(SaveSchema.CurrentVersion, SaveContainer.ReadHeader(_disk.ReadAllBytes(Paths.Main)).SchemaVersion);
        Assert.Equal(1, SaveContainer.ReadHeader(_disk.ReadAllBytes(Paths.Backup)).SchemaVersion);
    }

    [Fact]
    public void A_stale_temp_file_is_ignored_by_load_and_replaced_by_save()
    {
        var service = Services.Over(_disk);
        service.Save("hero", Games.Sample(gold: 1));
        _disk.Put(Paths.Temp, [0x47, 0x53]);

        Assert.Equal(1, service.Load("hero").Save!.Game.Wallet.Gold);
        service.Save("hero", Games.Sample(gold: 2));
        Assert.Equal(2, service.Load("hero").Save!.Game.Wallet.Gold);
        Assert.False(_disk.FileExists(Paths.Temp));
    }

    [Fact]
    public void An_unreadable_main_file_falls_back_to_the_backup()
    {
        Services.Over(_disk).Save("hero", Games.Sample(gold: 1));
        Services.Over(_disk).Save("hero", Games.Sample(gold: 2));
        var locked = new FaultyReadFileSystem(_disk)
        {
            ReadError = path => path == Paths.Main ? new UnauthorizedAccessException("locked by another process") : null,
        };

        var result = Services.Over(locked).Load("hero");
        Assert.Equal(LoadStatus.RecoveredFromBackup, result.Status);
        Assert.Equal(SaveProblem.Unreadable, Assert.Single(result.Problems).Problem);
    }

    [Fact]
    public void A_bad_write_caught_by_read_back_leaves_the_previous_save_live()
    {
        Services.Over(_disk).Save("hero", Games.Sample(gold: 1));
        var flaky = new FaultyReadFileSystem(_disk)
        {
            ReadFilter = (path, data) => path.EndsWith(".tmp", StringComparison.Ordinal) ? data[..^1] : data,
        };

        Assert.Throws<IOException>(() => Services.Over(flaky).Save("hero", Games.Sample(gold: 2)));
        Assert.Equal(1, Services.Over(_disk).Load("hero").Save!.Game.Wallet.Gold);
    }

    [Fact]
    public void Without_backups_only_the_main_file_is_kept_and_tried()
    {
        var service = Services.Over(_disk, keepBackup: false);
        service.Save("hero", Games.Sample(gold: 1));
        service.Save("hero", Games.Sample(gold: 2));
        Assert.Equal(new[] { Paths.Main }, _disk.Paths.ToArray());
        Assert.Single(Services.Over(new InMemoryFileSystem(), keepBackup: false).Load("hero").Problems);
    }

    [Fact]
    public void An_invalid_game_is_rejected_and_nothing_is_written()
    {
        var bad = Games.Sample() with { Inventory = [new ItemStack("core:sword", 0)] };
        Assert.Throws<SaveFileException>(() => Services.Over(_disk).Save("hero", bad));
        Assert.Empty(_disk.Paths);
    }

    [Theory]
    [InlineData("../escape")]
    [InlineData("C:")]
    [InlineData("Hero")]
    [InlineData("")]
    [InlineData("a/b")]
    [InlineData("this-slot-name-is-much-too-long-to-use")]
    public void Unsafe_slot_names_are_rejected(string slot)
    {
        Assert.False(SaveService.IsValidSlotName(slot));
        Assert.Throws<ArgumentException>(() => Services.Over(_disk).Save(slot, Games.Sample()));
    }

    [Fact]
    public void Options_are_validated()
    {
        Assert.Throws<ArgumentException>(() => new SaveService(_disk, new SaveOptions { Directory = " " }, Services.Codec()));
        Assert.Throws<ArgumentException>(() => new SaveService(_disk, new SaveOptions { Directory = "d", Extension = "sav" }, Services.Codec()));
    }
}
