using DayNight.Core.Randomness;
using DayNight.Core.World;

namespace DayNight.Core.Tests;

public class LandscapeTests
{
    [Fact]
    public void Same_seed_gives_the_same_landscape()
    {
        var a = Landscape.Generate(new Rng(42), 0.16f);
        var b = Landscape.Generate(new Rng(42), 0.16f);
        Assert.Equal(a.Stars, b.Stars);
        Assert.Equal(a.Lamps, b.Lamps);
        Assert.Equal(a.Ground.Heights, b.Ground.Heights);
    }

    [Fact]
    public void Different_seeds_give_different_landscapes()
    {
        var a = Landscape.Generate(new Rng(1), 0.16f);
        var b = Landscape.Generate(new Rng(2), 0.16f);
        Assert.NotEqual(a.Stars[0], b.Stars[0]);
    }

    [Theory]
    [InlineData(1UL)]
    [InlineData(7UL)]
    [InlineData(123456789UL)]
    public void Everything_stays_on_screen(ulong seed)
    {
        var land = Landscape.Generate(new Rng(seed), 0.16f);
        Assert.Equal(Landscape.StarCount, land.Stars.Count);
        Assert.All(land.Stars, s =>
        {
            Assert.InRange(s.X, 0f, 1f);
            Assert.InRange(s.Y, 0f, 1f);
        });
        Assert.All(land.Hills, layer => Assert.All(layer.Heights, h => Assert.InRange(h, 0f, 1f)));
        Assert.All(land.Houses, h => Assert.InRange(h.X + h.Width, 0f, 0.96f));
        Assert.All(land.Lamps, l => Assert.InRange(l.X, 0f, 1f));
    }

    [Theory]
    [InlineData(3UL)]
    [InlineData(99UL)]
    public void Houses_do_not_overlap(ulong seed)
    {
        var houses = Landscape.Generate(new Rng(seed), 0.16f).Houses.OrderBy(h => h.X).ToList();
        Assert.InRange(houses.Count, 5, 7);
        for (var i = 1; i < houses.Count; i++)
        {
            Assert.True(houses[i - 1].X + houses[i - 1].Width <= houses[i].X);
        }
    }

    [Fact]
    public void Lamp_thresholds_are_jittered_around_the_base()
    {
        var lamps = Landscape.Generate(new Rng(5), 0.2f).Lamps;
        var windows = lamps.Where(l => l.Kind == LampKind.Window).Select(l => l.OnThreshold).ToList();
        Assert.All(windows, t => Assert.InRange(t, 0.14f, 0.26f));
        Assert.True(windows.Distinct().Count() > 1);
        Assert.Equal(4, lamps.Count(l => l.Kind == LampKind.StreetLamp));
    }

    [Fact]
    public void Every_window_belongs_to_exactly_one_house()
    {
        var land = Landscape.Generate(new Rng(11), 0.16f);
        var referenced = land.Houses.SelectMany(h => h.WindowLamps).ToList();
        Assert.Equal(referenced.Count, referenced.Distinct().Count());
        Assert.All(referenced, i => Assert.Equal(LampKind.Window, land.Lamps[i].Kind));
        Assert.Equal(land.Lamps.Count(l => l.Kind == LampKind.Window), referenced.Count);
    }

    [Fact]
    public void Rng_is_deterministic_and_in_range()
    {
        var a = new Rng(9);
        var b = new Rng(9);
        for (var i = 0; i < 1000; i++)
        {
            var x = a.NextDouble();
            Assert.Equal(x, b.NextDouble());
            Assert.InRange(x, 0.0, 0.9999999999);
            Assert.InRange(a.Range(3, 6), 3, 5);
            b.Range(3, 6);
        }
        Assert.Throws<ArgumentOutOfRangeException>(() => a.Range(4, 4));
    }
}
