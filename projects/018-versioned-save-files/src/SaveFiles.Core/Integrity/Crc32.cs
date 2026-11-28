namespace SaveFiles.Core.Integrity;

/// <summary>
/// CRC-32 (IEEE 802.3, the polynomial used by zip, PNG and Ethernet), table-driven.
/// <para>
/// A CRC detects accidental damage: a truncated write, a flipped bit on a failing SD card,
/// a cloud-sync tool that mangled the file. It is not a security measure; anyone editing a
/// save can recompute it. Games that care about tampering use an HMAC with a key, which
/// only helps while the key stays out of the shipped binary.
/// </para>
/// The API is incremental (<see cref="Update"/>) so the container can checksum its header
/// and payload as one stream without concatenating them.
/// </summary>
public static class Crc32
{
    /// <summary>Starting state for <see cref="Update"/>.</summary>
    public const uint InitialState = 0xFFFF_FFFFu;

    private const uint ReflectedPolynomial = 0xEDB8_8320u;

    private static readonly uint[] Table = BuildTable();

    /// <summary>The CRC of <paramref name="data"/> in one call.</summary>
    public static uint Compute(ReadOnlySpan<byte> data) => Finish(Update(InitialState, data));

    /// <summary>Feeds more bytes into a running state.</summary>
    public static uint Update(uint state, ReadOnlySpan<byte> data)
    {
        foreach (var b in data)
        {
            state = Table[(state ^ b) & 0xFF] ^ (state >> 8);
        }
        return state;
    }

    /// <summary>Turns a running state into the final checksum.</summary>
    public static uint Finish(uint state) => ~state;

    private static uint[] BuildTable()
    {
        var table = new uint[256];
        for (uint i = 0; i < table.Length; i++)
        {
            var c = i;
            for (var bit = 0; bit < 8; bit++)
            {
                c = (c & 1) != 0 ? ReflectedPolynomial ^ (c >> 1) : c >> 1;
            }
            table[i] = c;
        }
        return table;
    }
}
