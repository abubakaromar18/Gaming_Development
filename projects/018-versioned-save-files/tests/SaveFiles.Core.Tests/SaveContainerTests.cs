using System.Buffers.Binary;
using SaveFiles.Core.Format;

namespace SaveFiles.Core.Tests;

public class SaveContainerTests
{
    private static readonly byte[] Payload = """{"hello":"world"}"""u8.ToArray();

    [Fact]
    public void Round_trips_version_and_payload()
    {
        var file = SaveContainer.Encode(4, Payload);
        var (version, payload) = SaveContainer.Decode(file);
        Assert.Equal(4, version);
        Assert.Equal(Payload, payload);
        Assert.Equal(SaveContainer.HeaderSize + Payload.Length, file.Length);
    }

    [Fact]
    public void Header_layout_is_little_endian_and_starts_with_magic()
    {
        var file = SaveContainer.Encode(3, Payload);
        Assert.Equal("GSAV"u8.ToArray(), file[..4]);
        Assert.Equal((ushort)1, BinaryPrimitives.ReadUInt16LittleEndian(file.AsSpan(4)));
        Assert.Equal((ushort)3, BinaryPrimitives.ReadUInt16LittleEndian(file.AsSpan(6)));
        Assert.Equal(Payload.Length, BinaryPrimitives.ReadInt32LittleEndian(file.AsSpan(8)));
    }

    [Fact]
    public void Every_truncation_is_detected()
    {
        var file = SaveContainer.Encode(4, Payload);
        for (var length = 0; length < file.Length; length++)
        {
            var ex = Assert.Throws<SaveFileException>(() => SaveContainer.Decode(file.AsSpan(0, length)));
            Assert.Equal(SaveProblem.Corrupt, ex.Problem);
        }
    }

    [Fact]
    public void Trailing_garbage_is_detected()
    {
        var file = SaveContainer.Encode(4, Payload).Append((byte)0).ToArray();
        var ex = Assert.Throws<SaveFileException>(() => SaveContainer.Decode(file));
        Assert.Contains("trailing", ex.Message);
    }

    [Fact]
    public void Every_single_bit_flip_anywhere_in_the_file_is_detected()
    {
        var file = SaveContainer.Encode(4, Payload);
        for (var bit = 0; bit < file.Length * 8; bit++)
        {
            var copy = file.ToArray();
            copy[bit / 8] ^= (byte)(1 << (bit % 8));
            var ex = Assert.Throws<SaveFileException>(() => SaveContainer.Decode(copy));
            Assert.True(ex.Problem is SaveProblem.Corrupt or SaveProblem.UnsupportedFormat, $"bit {bit}: {ex.Problem}");
        }
    }

    [Fact]
    public void Wrong_magic_is_not_a_save()
    {
        var file = SaveContainer.Encode(4, Payload);
        file[0] = (byte)'P';
        Assert.Contains("magic", Assert.Throws<SaveFileException>(() => SaveContainer.Decode(file)).Message);
    }

    [Fact]
    public void Unknown_container_version_is_unsupported_not_corrupt()
    {
        var file = SaveContainer.Encode(4, Payload);
        BinaryPrimitives.WriteUInt16LittleEndian(file.AsSpan(4), 2);
        Assert.Equal(SaveProblem.UnsupportedFormat, Assert.Throws<SaveFileException>(() => SaveContainer.Decode(file)).Problem);
    }

    [Fact]
    public void A_huge_declared_length_is_rejected_before_allocating()
    {
        var file = SaveContainer.Encode(4, Payload);
        BinaryPrimitives.WriteInt32LittleEndian(file.AsSpan(8), int.MaxValue);
        Assert.Contains("out of range", Assert.Throws<SaveFileException>(() => SaveContainer.ReadHeader(file)).Message);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(65536)]
    public void Encode_rejects_versions_that_do_not_fit(int version) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => SaveContainer.Encode(version, Payload));
}
