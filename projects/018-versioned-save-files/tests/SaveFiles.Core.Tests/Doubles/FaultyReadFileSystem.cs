using SaveFiles.Core.Storage;

namespace SaveFiles.Core.Tests.Doubles;

/// <summary>Wraps a file system and lets a test tamper with reads: fail them, or return different bytes.</summary>
public sealed class FaultyReadFileSystem(IFileSystem inner) : IFileSystem
{
    /// <summary>Given a path, return an exception to throw on read, or null to read normally.</summary>
    public Func<string, Exception?> ReadError { get; init; } = _ => null;

    /// <summary>Given a path and its real bytes, return the bytes the caller sees.</summary>
    public Func<string, byte[], byte[]> ReadFilter { get; init; } = (_, data) => data;

    public bool FileExists(string path) => inner.FileExists(path);

    public byte[] ReadAllBytes(string path)
    {
        if (ReadError(path) is { } error)
        {
            throw error;
        }
        return ReadFilter(path, inner.ReadAllBytes(path));
    }

    public void CreateDirectory(string path) => inner.CreateDirectory(path);

    public void WriteAllBytesDurable(string path, byte[] data) => inner.WriteAllBytesDurable(path, data);

    public void Move(string source, string destination) => inner.Move(source, destination);

    public void Replace(string source, string destination, string? backup) => inner.Replace(source, destination, backup);
}
