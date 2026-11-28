namespace SaveFiles.Core.Storage;

/// <summary>
/// The few file operations the save system needs. A seam for tests: an in-memory
/// implementation can simulate a crash at any byte of any write, which a real disk can't.
/// </summary>
public interface IFileSystem
{
    bool FileExists(string path);

    byte[] ReadAllBytes(string path);

    void CreateDirectory(string path);

    /// <summary>Creates or truncates <paramref name="path"/>, writes <paramref name="data"/> and flushes it to the device.</summary>
    void WriteAllBytesDurable(string path, byte[] data);

    /// <summary>Renames <paramref name="source"/> to <paramref name="destination"/>, which must not exist.</summary>
    void Move(string source, string destination);

    /// <summary>
    /// Atomically puts <paramref name="source"/> in place of the existing
    /// <paramref name="destination"/>. The old destination becomes <paramref name="backup"/>
    /// (replacing any older backup), or is discarded when <paramref name="backup"/> is null.
    /// </summary>
    void Replace(string source, string destination, string? backup);
}
