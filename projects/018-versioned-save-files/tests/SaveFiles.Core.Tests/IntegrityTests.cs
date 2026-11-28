using System.Text;
using SaveFiles.Core.Integrity;
using SaveFiles.Core.Randomness;

namespace SaveFiles.Core.Tests;

public class Crc32Tests
{
    [Fact]
    public void Matches_the_standard_check_value()
    {
        // The published check value for CRC-32/ISO-HDLC over "123456789".
        Assert.Equal(0xCBF43926u, Crc32.Compute("123456789"u8));
    }

    [Fact]
    public void Empty_input_is_zero() => Assert.Equal(0u, Crc32.Compute(ReadOnlySpan<byte>.Empty));

    [Fact]
    public void Incremental_updates_equal_a_single_pass()
    {
        var data = Encoding.UTF8.GetBytes("The quick brown fox jumps over the lazy dog");
        var state = Crc32.InitialState;
        foreach (var chunk in data.Chunk(7))
        {
            state = Crc32.Update(state, chunk);
        }
        Assert.Equal(0x414FA339u, Crc32.Finish(state));
        Assert.Equal(Crc32.Compute(data), Crc32.Finish(state));
    }

    [Fact]
    public void Every_single_bit_flip_changes_the_checksum()
    {
        var data = Encoding.UTF8.GetBytes("""{"wallet":{"gold":120}}""");
        var original = Crc32.Compute(data);
        for (var bit = 0; bit < data.Length * 8; bit++)
        {
            var copy = data.ToArray();
            copy[bit / 8] ^= (byte)(1 << (bit % 8));
            Assert.NotEqual(original, Crc32.Compute(copy));
        }
    }
}

public class Pcg32Tests
{
    [Fact]
    public void Matches_the_reference_implementation()
    {
        // First outputs of pcg32-demo with seed 42, stream 54.
        var rng = new Pcg32(42, 54);
        Assert.Equal(new uint[] { 0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293, 0xbfa4784b, 0xcbed606e },
            Enumerable.Range(0, 6).Select(_ => rng.NextUInt()).ToArray());
    }

    [Fact]
    public void NextInt_and_NextDouble_stay_in_range()
    {
        var rng = new Pcg32(9);
        for (var i = 0; i < 10_000; i++)
        {
            Assert.InRange(rng.NextInt(7), 0, 6);
            var d = rng.NextDouble();
            Assert.True(d >= 0 && d < 1);
        }
    }

    [Fact]
    public void NextInt_rejects_non_positive_bounds() =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new Pcg32(1).NextInt(0));
}
