namespace SaveFiles.Core.Storage;

/// <summary>The real disk.</summary>
public sealed class PhysicalFileSystem : IFileSystem
{
    public bool FileExists(string path) => File.Exists(path);

    public byte[] ReadAllBytes(string path) => File.ReadAllBytes(path);

    public void CreateDirectory(string path) => Directory.CreateDirectory(path);

    public void WriteAllBytesDurable(string path, byte[] data)
    {
        using var stream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None, bufferSize: 4096, FileOptions.WriteThrough);
        stream.Write(data);
        // Flush(true) asks the OS to push its cache to the device (fsync / FlushFileBuffers).
        // Without it, a power cut after the rename below could leave a renamed but empty file.
        stream.Flush(flushToDisk: true);
    }

    public void Move(string source, string destination) => File.Move(source, destination, overwrite: false);

    // File.Replace is rename-based on every platform .NET supports (ReplaceFileW on Windows,
    // rename(2) on Unix), so readers see either the old file or the new one, never a mix.
    public void Replace(string source, string destination, string? backup) => File.Replace(source, destination, backup);
}
