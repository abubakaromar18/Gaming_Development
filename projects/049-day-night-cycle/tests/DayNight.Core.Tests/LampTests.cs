using DayNight.Core.Colors;
using DayNight.Core.World;

namespace DayNight.Core.Tests;

public class LampTests
{
    private static LampController Single(float threshold = 0.2f, float hysteresis = 0.05f, float fade = 0.5f) =>
        new(new[] { new LampSpec(LampKind.StreetLamp, 0, 0, LinearColor.White, threshold) }, hysteresis, fade);

    [Fact]
    public void Switches_on_below_threshold_and_fades_in()
    {
        var lamps = Single(fade: 0.5f);
        lamps.Update(0.15f, 0.25f);
        Assert.True(lamps.IsOn(0));
        Assert.Equal(0.5f, lamps.Brightness(0), 4);
        lamps.Update(0.15f, 1f);
        Assert.Equal(1f, lamps.Brightness(0), 4);
    }

    [Fact]
    public void Hysteresis_prevents_flicker_at_the_threshold()
    {
        var lamps = Single(threshold: 0.2f, hysteresis: 0.05f);
        var toggles = 0;
        var wasOn = false;
        // Light wobbling ±0.02 around the threshold, as it would with a cloud or noise.
        for (var i = 0; i < 200; i++)
        {
            lamps.Update(0.19f + (i % 2) * 0.04f, 1f / 60f);
            if (lamps.IsOn(0) != wasOn)
            {
                toggles++;
                wasOn = lamps.IsOn(0);
            }
        }
        Assert.Equal(1, toggles);
    }

    [Fact]
    public void Switches_off_only_above_threshold_plus_margin()
    {
        var lamps = Single(threshold: 0.2f, hysteresis: 0.05f);
        lamps.Settle(0.1f);
        lamps.Update(0.24f, 0f);
        Assert.True(lamps.IsOn(0));
        lamps.Update(0.26f, 0f);
        Assert.False(lamps.IsOn(0));
    }

    [Fact]
    public void Settle_skips_the_fade()
    {
        var lamps = Single();
        lamps.Settle(0.0f);
        Assert.Equal(1f, lamps.Brightness(0));
        lamps.Settle(1.0f);
        Assert.Equal(0f, lamps.Brightness(0));
    }

    [Fact]
    public void Rejects_invalid_arguments()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => Single(hysteresis: -1));
        Assert.Throws<ArgumentOutOfRangeException>(() => Single(fade: 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => Single().Update(0.1f, -1f));
    }
}
