using DayNight.Core.Lighting;
using DayNight.Core.Simulation;

namespace DayNight.Core.Tests;

public class WorldTests
{
    [Fact]
    public void A_full_day_raises_each_phase_change_once_in_order()
    {
        var world = DayNightWorld.Create(seed: 1, startHour: 0, hoursPerRealSecond: 0.1);
        var changes = new List<PhaseChange>();
        world.PhaseChanged += changes.Add;

        // 240 real seconds at 60 fps is one game day.
        for (var i = 0; i < 240 * 60; i++)
        {
            world.Update(1.0 / 60.0);
        }

        Assert.Equal(
            new[] { DayPhase.Dawn, DayPhase.Day, DayPhase.Dusk, DayPhase.Night },
            changes.Select(c => c.To).ToArray());
        Assert.Equal(DayPhase.Night, changes[0].From);
        Assert.Equal(24.0, world.Clock.TotalHours, 6);
    }

    [Fact]
    public void A_huge_frame_is_sub_stepped_so_no_phase_is_skipped()
    {
        var world = DayNightWorld.Create(seed: 1, startHour: 0, hoursPerRealSecond: 1.0);
        var changes = new List<DayPhase>();
        world.PhaseChanged += c => changes.Add(c.To);

        world.Update(24.0); // a whole day in one frame

        Assert.Equal(new[] { DayPhase.Dawn, DayPhase.Day, DayPhase.Dusk, DayPhase.Night }, changes.ToArray());
    }

    [Fact]
    public void Frame_rate_does_not_change_where_the_day_ends_up()
    {
        var fast = DayNightWorld.Create(seed: 3, startHour: 4, hoursPerRealSecond: 0.2);
        var slow = DayNightWorld.Create(seed: 3, startHour: 4, hoursPerRealSecond: 0.2);
        for (var i = 0; i < 144 * 30; i++)
        {
            fast.Update(1.0 / 144.0);
        }
        for (var i = 0; i < 20 * 30; i++)
        {
            slow.Update(1.0 / 20.0);
        }

        Assert.Equal(fast.Clock.TimeOfDay, slow.Clock.TimeOfDay, 6);
        Assert.Equal(fast.Phase, slow.Phase);
        Assert.Equal(fast.Atmosphere.Ambient.Luminance, slow.Atmosphere.Ambient.Luminance, 4);
        Assert.Equal(fast.Lamps.LitCount, slow.Lamps.LitCount);
    }

    [Fact]
    public void Lamps_are_lit_at_night_and_dark_at_noon()
    {
        var world = DayNightWorld.Create(seed: 8, startHour: 12);
        Assert.Equal(0, world.Lamps.LitCount);

        world.SkipTo(0);
        Assert.Equal(world.Lamps.Count, world.Lamps.LitCount);
        Assert.All(Enumerable.Range(0, world.Lamps.Count), i => Assert.Equal(1f, world.Lamps.Brightness(i)));
    }

    [Fact]
    public void Lamps_come_on_staggered_through_dusk()
    {
        var world = DayNightWorld.Create(seed: 8, startHour: 17, hoursPerRealSecond: 0.05);
        var litOverTime = new List<int>();
        while (world.Clock.TimeOfDay < 21)
        {
            world.Update(0.5);
            litOverTime.Add(world.Lamps.LitCount);
        }

        // Lamp count only grows, and passes through several partial states on the way.
        for (var i = 1; i < litOverTime.Count; i++)
        {
            Assert.True(litOverTime[i] >= litOverTime[i - 1]);
        }
        Assert.Equal(world.Lamps.Count, litOverTime[^1]);
        Assert.True(litOverTime.Distinct().Count() >= 4, $"Only {litOverTime.Distinct().Count()} distinct lit counts.");
    }

    [Fact]
    public void Skip_to_raises_phase_changes_on_the_way()
    {
        var world = DayNightWorld.Create(seed: 1, startHour: 12);
        var changes = new List<DayPhase>();
        world.PhaseChanged += c => changes.Add(c.To);
        world.SkipTo(7);
        Assert.Equal(new[] { DayPhase.Dusk, DayPhase.Night, DayPhase.Dawn, DayPhase.Day }, changes.ToArray());
        Assert.Equal(7.0, world.Clock.TimeOfDay, 6);
        Assert.Equal(1, world.Clock.Day);
    }

    [Fact]
    public void Scrubbing_backwards_updates_light_and_phase()
    {
        var world = DayNightWorld.Create(seed: 1, startHour: 13);
        var changes = new List<PhaseChange>();
        world.PhaseChanged += changes.Add;
        world.Scrub(2);
        Assert.Equal(DayPhase.Night, world.Phase);
        Assert.Equal(world.Profile.Atmosphere.Evaluate(2), world.Atmosphere);
        Assert.Single(changes);
        Assert.Equal(0, world.Clock.Day);
    }

    [Fact]
    public void Pausing_freezes_the_clock_but_lamps_still_finish_fading()
    {
        var world = DayNightWorld.Create(seed: 4, startHour: 19.0, hoursPerRealSecond: 0.1);
        world.Update(0.1); // lamps begin to come on
        world.Clock.Paused = true;
        var hour = world.Clock.TimeOfDay;
        var before = Enumerable.Range(0, world.Lamps.Count).Sum(world.Lamps.Brightness);
        world.Update(1.0);
        var after = Enumerable.Range(0, world.Lamps.Count).Sum(world.Lamps.Brightness);
        Assert.Equal(hour, world.Clock.TimeOfDay);
        Assert.True(after >= before);
        Assert.Equal(1.1, world.RealSeconds, 9);
    }
}
