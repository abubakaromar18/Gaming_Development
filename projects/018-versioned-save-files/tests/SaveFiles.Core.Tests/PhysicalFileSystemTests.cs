using SaveFiles.Core.Storage;

namespace SaveFiles.Core.Tests;

/// <summary>The same save/load path against the real disk, in a throwaway temp directory.</summary>
public sealed class PhysicalFileSystemTests : IDisposable
{
    private readonly string _dir = Directory.CreateTempSubdirectory("savefiles-tests-").FullName;

    public void Dispose() => Directory.Delete(_dir, recursive: true);

    [Fact]
    public void Saves_rotate_and_recover_on_a_real_disk()
    {
        var service = SaveService.ForDirectory(Path.Combine(_dir, "nested", "saves"));
        var paths = service.PathsFor("slot_1");

        service.Save("slot_1", Games.Sample(gold: 1));
        service.Save("slot_1", Games.Sample(gold: 2));
        Assert.True(File.Exists(paths.Main));
        Assert.True(File.Exists(paths.Backup));
        Assert.False(File.Exists(paths.Temp));
        Assert.Equal(2, service.Load("slot_1").Save!.Game.Wallet.Gold);

        var bytes = File.ReadAllBytes(paths.Main);
        bytes[^1] ^= 0xFF;
        File.WriteAllBytes(paths.Main, bytes);

        var result = service.Load("slot_1");
        Assert.Equal(LoadStatus.RecoveredFromBackup, result.Status);
        Assert.Equal(1, result.Save!.Game.Wallet.Gold);
    }

    [Fact]
    public void Durable_write_truncates_an_existing_longer_file()
    {
        var fs = new PhysicalFileSystem();
        var path = Path.Combine(_dir, "f.bin");
        fs.WriteAllBytesDurable(path, [1, 2, 3, 4, 5]);
        fs.WriteAllBytesDurable(path, [9]);
        Assert.Equal(new byte[] { 9 }, fs.ReadAllBytes(path));
    }

    [Fact]
    public void Move_refuses_to_overwrite()
    {
        var fs = new PhysicalFileSystem();
        var a = Path.Combine(_dir, "a");
        var b = Path.Combine(_dir, "b");
        fs.WriteAllBytesDurable(a, [1]);
        fs.WriteAllBytesDurable(b, [2]);
        Assert.Throws<IOException>(() => fs.Move(a, b));
    }
}
