using System.Text.RegularExpressions;
using SaveFiles.Core.Format;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core.Storage;

/// <summary>
/// Saves and loads named slots with crash-safe writes and a rolling backup.
/// <para><b>Save</b> never writes over the live file:</para>
/// <code>
/// 1. write slot.sav.tmp and flush it to the device
/// 2. read it back and decode it (optional, on by default)
/// 3. atomically rename slot.sav.tmp → slot.sav, the old slot.sav → slot.sav.bak
/// </code>
/// A crash or power cut during 1 or 2 leaves the old save untouched. Step 3 is a rename,
/// which the OS performs atomically. A damaged main file is discarded rather than rotated,
/// so it can never push out a good backup. So at every instant, at least one of slot.sav and
/// slot.sav.bak holds a complete, checksummed save.
/// <para><b>Load</b> tries slot.sav, then slot.sav.bak, and reports why each rejected file failed.</para>
/// </summary>
public sealed partial class SaveService
{
    private readonly IFileSystem _fs;
    private readonly SaveOptions _options;
    private readonly SaveCodec _codec;

    public SaveService(IFileSystem fileSystem, SaveOptions options, SaveCodec codec)
    {
        _fs = fileSystem ?? throw new ArgumentNullException(nameof(fileSystem));
        _options = (options ?? throw new ArgumentNullException(nameof(options))).Validated();
        _codec = codec ?? throw new ArgumentNullException(nameof(codec));
    }

    /// <summary>A service over the real disk with the current schema.</summary>
    public static SaveService ForDirectory(string directory) =>
        new(new PhysicalFileSystem(), new SaveOptions { Directory = directory }, new SaveCodec(SaveSchema.CreatePipeline()));

    /// <summary>Slot names become file names, so only a safe alphabet is allowed (no "../", no drive letters).</summary>
    public static bool IsValidSlotName(string slot) => SlotNamePattern().IsMatch(slot);

    public SlotPaths PathsFor(string slot)
    {
        if (slot is null || !IsValidSlotName(slot))
        {
            throw new ArgumentException($"Slot name \"{slot}\" must be 1-32 characters of a-z, 0-9, '_' or '-'.", nameof(slot));
        }
        var main = Path.Combine(_options.Directory, slot + _options.Extension);
        return new SlotPaths(main, main + ".bak", main + ".tmp");
    }

    /// <summary>Saves <paramref name="game"/> to <paramref name="slot"/>.</summary>
    /// <exception cref="SaveFileException">The game state breaks a schema rule (nothing is written).</exception>
    /// <exception cref="IOException">The write failed; the previous save is still intact.</exception>
    public void Save(string slot, SaveGame game)
    {
        var paths = PathsFor(slot);
        var bytes = _codec.Encode(game);

        _fs.CreateDirectory(_options.Directory);
        _fs.WriteAllBytesDurable(paths.Temp, bytes);

        if (_options.VerifyAfterWrite)
        {
            var written = _fs.ReadAllBytes(paths.Temp);
            if (!written.AsSpan().SequenceEqual(bytes))
            {
                throw new IOException($"Read-back of {paths.Temp} did not match what was written; the previous save was kept.");
            }
        }

        if (_fs.FileExists(paths.Main))
        {
            // Only an intact save earns the backup spot. Rotating a damaged main file into
            // .bak would destroy the one good copy the loader just fell back to.
            var rotate = _options.KeepBackup && IsIntact(paths.Main);
            _fs.Replace(paths.Temp, paths.Main, rotate ? paths.Backup : null);
        }
        else
        {
            _fs.Move(paths.Temp, paths.Main);
        }
    }

    /// <summary>Loads <paramref name="slot"/>, falling back to its backup. Never throws for bad files.</summary>
    public LoadResult Load(string slot)
    {
        var paths = PathsFor(slot);
        var candidates = _options.KeepBackup ? new[] { paths.Main, paths.Backup } : new[] { paths.Main };
        var problems = new List<FileProblem>();

        foreach (var path in candidates)
        {
            if (!_fs.FileExists(path))
            {
                problems.Add(new FileProblem(path, SaveProblem.Missing, "File does not exist."));
                continue;
            }

            byte[] bytes;
            try
            {
                bytes = _fs.ReadAllBytes(path);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                problems.Add(new FileProblem(path, SaveProblem.Unreadable, ex.Message));
                continue;
            }

            try
            {
                var save = _codec.Decode(bytes);
                var status = path == paths.Main ? LoadStatus.Loaded : LoadStatus.RecoveredFromBackup;
                return new LoadResult(status, save, path, problems);
            }
            catch (SaveFileException ex)
            {
                problems.Add(new FileProblem(path, ex.Problem, ex.Message));
            }
        }

        var failure = problems.TrueForAll(p => p.Problem == SaveProblem.Missing) ? LoadStatus.NotFound : LoadStatus.Unrecoverable;
        return new LoadResult(failure, null, null, problems);
    }

    private bool IsIntact(string path)
    {
        try
        {
            SaveContainer.Decode(_fs.ReadAllBytes(path));
            return true;
        }
        catch (Exception ex) when (ex is SaveFileException or IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    [GeneratedRegex("^[a-z0-9_-]{1,32}$", RegexOptions.CultureInvariant)]
    private static partial Regex SlotNamePattern();
}
