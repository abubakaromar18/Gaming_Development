using SaveFiles.Core.Storage;

namespace SaveFiles.Core.Tests.Doubles;

/// <summary>The process "died". Deliberately not an IOException, so no production catch block swallows it.</summary>
public sealed class SimulatedCrash : Exception
{
    public SimulatedCrash(int step) : base($"Simulated crash at step {step}.") { }
}

/// <summary>
/// Wraps an <see cref="InMemoryFileSystem"/> and dies at a chosen step, leaving the disk
/// exactly as a power cut would. Steps are counted pessimistically:
/// <list type="bullet">
/// <item>writing n bytes is n + 1 steps: a crash can leave any prefix of the data on disk;</item>
/// <item>Replace with a backup is two renames (old → backup, then new → main), so a crash can
///   land between them with no main file at all;</item>
/// <item>Move and Replace without a backup are single atomic renames.</item>
/// </list>
/// After the crash, tests "reboot" by building a fresh service over <see cref="Disk"/>.
/// </summary>
public sealed class CrashingFileSystem : IFileSystem
{
    private readonly int _crashAtStep;
    private int _step;

    public CrashingFileSystem(InMemoryFileSystem disk, int crashAtStep)
    {
        Disk = disk;
        _crashAtStep = crashAtStep;
    }

    public InMemoryFileSystem Disk { get; }

    public bool FileExists(string path) => Disk.FileExists(path);

    public byte[] ReadAllBytes(string path) => Disk.ReadAllBytes(path);

    public void CreateDirectory(string path) => Disk.CreateDirectory(path);

    public void WriteAllBytesDurable(string path, byte[] data)
    {
        // The OS truncates first, then data lands front to back.
        for (var length = 0; length <= data.Length; length++)
        {
            Disk.WriteAllBytesDurable(path, data[..length]);
            Tick();
        }
    }

    public void Move(string source, string destination)
    {
        Disk.Move(source, destination);
        Tick();
    }

    public void Replace(string source, string destination, string? backup)
    {
        if (backup is null)
        {
            Disk.Replace(source, destination, null);
            Tick();
            return;
        }
        Disk.Put(backup, Disk.ReadAllBytes(destination));
        Disk.Delete(destination);
        Tick();
        Disk.Move(source, destination);
        Tick();
    }

    private void Tick()
    {
        if (_step++ == _crashAtStep)
        {
            throw new SimulatedCrash(_crashAtStep);
        }
    }
}
