using SaveFiles.Core.Storage;

namespace SaveFiles.Core.Tests.Doubles;

/// <summary>A dictionary posing as a disk. Rename-based operations are atomic, like a real file system's.</summary>
public sealed class InMemoryFileSystem : IFileSystem
{
    private readonly Dictionary<string, byte[]> _files = new(StringComparer.Ordinal);

    public IReadOnlyCollection<string> Paths => _files.Keys;

    public bool FileExists(string path) => _files.ContainsKey(path);

    public byte[] ReadAllBytes(string path) =>
        _files.TryGetValue(path, out var data) ? data.ToArray() : throw new FileNotFoundException("No such file.", path);

    public void CreateDirectory(string path)
    {
    }

    public void WriteAllBytesDurable(string path, byte[] data) => _files[path] = data.ToArray();

    public void Move(string source, string destination)
    {
        if (_files.ContainsKey(destination))
        {
            throw new IOException($"{destination} already exists.");
        }
        _files[destination] = Take(source);
    }

    public void Replace(string source, string destination, string? backup)
    {
        if (!_files.ContainsKey(destination))
        {
            throw new FileNotFoundException("Replace needs an existing destination.", destination);
        }
        var incoming = Take(source);
        var previous = _files[destination];
        if (backup is not null)
        {
            _files[backup] = previous;
        }
        _files[destination] = incoming;
    }

    /// <summary>Puts raw bytes on the "disk", bypassing the save system.</summary>
    public void Put(string path, byte[] data) => _files[path] = data.ToArray();

    public void Delete(string path) => _files.Remove(path);

    /// <summary>Edits a stored file in place, e.g. to flip a bit.</summary>
    public void Mutate(string path, Action<byte[]> edit) => edit(_files[path]);

    /// <summary>Replaces a stored file with its first <paramref name="length"/> bytes.</summary>
    public void Truncate(string path, int length) => _files[path] = _files[path][..length];

    private byte[] Take(string path)
    {
        if (!_files.Remove(path, out var data))
        {
            throw new FileNotFoundException("No such file.", path);
        }
        return data;
    }
}
