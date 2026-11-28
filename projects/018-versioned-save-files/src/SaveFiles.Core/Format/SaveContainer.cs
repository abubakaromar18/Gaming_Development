using System.Buffers.Binary;
using SaveFiles.Core.Integrity;

namespace SaveFiles.Core.Format;

/// <summary>The fixed header in front of every save payload.</summary>
/// <param name="SchemaVersion">Version of the JSON document inside, used to pick migrations.</param>
/// <param name="PayloadLength">Bytes of payload that follow the header.</param>
/// <param name="Checksum">CRC-32 over the header's first 12 bytes and the payload.</param>
public readonly record struct ContainerHeader(int SchemaVersion, int PayloadLength, uint Checksum);

/// <summary>
/// The on-disk envelope. Little-endian, 16-byte header, then a UTF-8 JSON payload:
/// <code>
/// offset size field
///      0    4 magic "GSAV"          identifies the file type, rejects random files fast
///      4    2 container version     layout of this header (1)
///      6    2 schema version        layout of the JSON payload (1..CurrentVersion)
///      8    4 payload length        exact; detects truncation and trailing garbage
///     12    4 CRC-32                over bytes 0..11 and the payload
///     16    n payload
/// </code>
/// Two separate versions keep two kinds of change apart: the container (rarely changes,
/// would need new parsing code) and the schema (changes most patches, handled by
/// migrations). The schema version lives in the header so the loader knows which
/// migrations to run before it touches the JSON.
/// </summary>
public static class SaveContainer
{
    public const ushort ContainerVersion = 1;
    public const int HeaderSize = 16;

    /// <summary>Upper bound on the payload so a damaged length field cannot trigger a huge allocation.</summary>
    public const int MaxPayloadBytes = 16 * 1024 * 1024;

    private const int ChecksummedHeaderBytes = 12;

    /// <summary>"GSAV" in ASCII.</summary>
    public static ReadOnlySpan<byte> Magic => "GSAV"u8;

    /// <summary>Wraps a payload in a header with its checksum.</summary>
    public static byte[] Encode(int schemaVersion, ReadOnlySpan<byte> payload)
    {
        if (schemaVersion is < 1 or > ushort.MaxValue)
        {
            throw new ArgumentOutOfRangeException(nameof(schemaVersion), schemaVersion, "Must fit in 16 bits and be at least 1.");
        }
        if (payload.Length > MaxPayloadBytes)
        {
            throw new ArgumentException($"Payload is {payload.Length} bytes; the limit is {MaxPayloadBytes}.", nameof(payload));
        }

        var file = new byte[HeaderSize + payload.Length];
        var span = file.AsSpan();
        Magic.CopyTo(span);
        BinaryPrimitives.WriteUInt16LittleEndian(span[4..], ContainerVersion);
        BinaryPrimitives.WriteUInt16LittleEndian(span[6..], (ushort)schemaVersion);
        BinaryPrimitives.WriteInt32LittleEndian(span[8..], payload.Length);
        payload.CopyTo(span[HeaderSize..]);
        BinaryPrimitives.WriteUInt32LittleEndian(span[12..], ComputeChecksum(span[..ChecksummedHeaderBytes], payload));
        return file;
    }

    /// <summary>Reads only the header. Throws <see cref="SaveFileException"/> if it is not a valid save header.</summary>
    public static ContainerHeader ReadHeader(ReadOnlySpan<byte> file)
    {
        if (file.Length < HeaderSize)
        {
            throw new SaveFileException(SaveProblem.Corrupt, $"File is {file.Length} bytes, shorter than the {HeaderSize}-byte header.");
        }
        if (!file[..4].SequenceEqual(Magic))
        {
            throw new SaveFileException(SaveProblem.Corrupt, "Missing the GSAV magic number: not a save file.");
        }
        var containerVersion = BinaryPrimitives.ReadUInt16LittleEndian(file[4..]);
        if (containerVersion != ContainerVersion)
        {
            throw new SaveFileException(SaveProblem.UnsupportedFormat, $"Container version {containerVersion} is not supported (expected {ContainerVersion}).");
        }
        var schemaVersion = BinaryPrimitives.ReadUInt16LittleEndian(file[6..]);
        var length = BinaryPrimitives.ReadInt32LittleEndian(file[8..]);
        if (length is < 0 or > MaxPayloadBytes)
        {
            throw new SaveFileException(SaveProblem.Corrupt, $"Declared payload length {length} is out of range.");
        }
        var checksum = BinaryPrimitives.ReadUInt32LittleEndian(file[12..]);
        return new ContainerHeader(schemaVersion, length, checksum);
    }

    /// <summary>
    /// Validates the whole file and returns its schema version and payload.
    /// Throws <see cref="SaveFileException"/> (<see cref="SaveProblem.Corrupt"/> or
    /// <see cref="SaveProblem.UnsupportedFormat"/>) on any damage.
    /// </summary>
    public static (int SchemaVersion, byte[] Payload) Decode(ReadOnlySpan<byte> file)
    {
        var header = ReadHeader(file);
        var expectedLength = HeaderSize + header.PayloadLength;
        if (file.Length != expectedLength)
        {
            var what = file.Length < expectedLength ? "truncated" : "has trailing bytes";
            throw new SaveFileException(SaveProblem.Corrupt, $"File {what}: {file.Length} bytes, header says {expectedLength}.");
        }

        var payload = file[HeaderSize..];
        var actual = ComputeChecksum(file[..ChecksummedHeaderBytes], payload);
        if (actual != header.Checksum)
        {
            throw new SaveFileException(SaveProblem.Corrupt, $"Checksum mismatch: stored 0x{header.Checksum:X8}, computed 0x{actual:X8}.");
        }
        return (header.SchemaVersion, payload.ToArray());
    }

    // The header fields are covered too, so a flipped bit in the schema version or length
    // is caught even when the payload is intact.
    private static uint ComputeChecksum(ReadOnlySpan<byte> headerFields, ReadOnlySpan<byte> payload) =>
        Crc32.Finish(Crc32.Update(Crc32.Update(Crc32.InitialState, headerFields), payload));
}
