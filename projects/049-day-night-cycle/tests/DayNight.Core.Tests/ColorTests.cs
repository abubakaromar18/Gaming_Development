using DayNight.Core.Colors;
using DayNight.Core.Lighting;

namespace DayNight.Core.Tests;

public class ColorTests
{
    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(10)]
    [InlineData(128)]
    [InlineData(200)]
    [InlineData(255)]
    public void Srgb_round_trips_through_linear(int value)
    {
        var b = (byte)value;
        Assert.Equal(new Rgba(b, b, b), LinearColor.FromSrgb(b, b, b).ToSrgb());
    }

    [Fact]
    public void Hex_parses_with_or_without_hash()
    {
        Assert.Equal(LinearColor.FromSrgb(0xff, 0x80, 0x10), LinearColor.FromHex("#ff8010"));
        Assert.Equal(LinearColor.FromHex("#ff8010"), LinearColor.FromHex("FF8010"));
    }

    [Theory]
    [InlineData("#fff")]
    [InlineData("#12345g")]
    [InlineData("")]
    public void Malformed_hex_is_rejected(string hex) =>
        Assert.Throws<FormatException>(() => LinearColor.FromHex(hex));

    [Fact]
    public void Blending_in_linear_light_is_brighter_than_naive_srgb_midpoint()
    {
        // Half black, half white is half the light: 0.5 linear, which is sRGB 188, not 128.
        // Averaging the sRGB bytes instead is the classic too-dark blend.
        var mid = LinearColor.Lerp(LinearColor.Black, LinearColor.White, 0.5f).ToSrgb();
        Assert.Equal(new Rgba(188, 188, 188), mid);
    }

    [Fact]
    public void Output_is_clamped_and_nan_safe()
    {
        Assert.Equal(new Rgba(255, 0, 0), new LinearColor(5f, -2f, float.NaN).ToSrgb());
    }

    [Fact]
    public void Identity_grade_changes_nothing()
    {
        var c = new LinearColor(0.3f, 0.6f, 0.05f);
        var graded = ColorGrade.Identity.Apply(c);
        Assert.Equal(c.R, graded.R, 5);
        Assert.Equal(c.G, graded.G, 5);
        Assert.Equal(c.B, graded.B, 5);
    }

    [Fact]
    public void Zero_saturation_makes_grey_with_the_same_luminance()
    {
        var c = new LinearColor(0.8f, 0.2f, 0.1f);
        var grey = new ColorGrade(1f, 0f, 1f, LinearColor.White).Apply(c);
        Assert.Equal(grey.R, grey.G, 5);
        Assert.Equal(grey.G, grey.B, 5);
        Assert.Equal(c.Luminance, grey.Luminance, 5);
    }

    [Fact]
    public void Contrast_pivots_around_mid_grey()
    {
        var grade = new ColorGrade(1f, 1f, 2f, LinearColor.White);
        var grey = new LinearColor(ColorGrade.MidGrey, ColorGrade.MidGrey, ColorGrade.MidGrey);
        Assert.Equal(ColorGrade.MidGrey, grade.Apply(grey).R, 5);
        Assert.True(grade.Apply(LinearColor.White).R > 1f);
        Assert.Equal(0f, grade.Apply(new LinearColor(0.05f, 0.05f, 0.05f)).R, 5); // clamped, never negative
    }

    [Fact]
    public void Exposure_and_tint_multiply()
    {
        var grade = new ColorGrade(2f, 1f, 1f, new LinearColor(1f, 0.5f, 0f));
        var result = grade.Apply(new LinearColor(0.25f, 0.25f, 0.25f));
        Assert.Equal(0.5f, result.R, 5);
        Assert.Equal(0.25f, result.G, 5);
        Assert.Equal(0f, result.B, 5);
    }
}
