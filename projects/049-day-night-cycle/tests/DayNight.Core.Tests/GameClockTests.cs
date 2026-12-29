using DayNight.Core.Time;

namespace DayNight.Core.Tests;

public class GameClockTests
{
    [Fact]
    public void Time_scale_converts_real_seconds_to_game_hours()
    {
        var clock = new GameClock(startHour: 6, hoursPerRealSecond: 0.5);
        Assert.Equal(2.0, clock.ToGameHours(4.0), 9);
    }

    [Fact]
    public void Advancing_past_midnight_counts_days()
    {
        var clock = new GameClock(startHour: 22);
        clock.AdvanceHours(5);
        Assert.Equal(1, clock.Day);
        Assert.Equal(3.0, clock.TimeOfDay, 9);

        clock.AdvanceHours(24 * 3);
        Assert.Equal(4, clock.Day);
        Assert.Equal(3.0, clock.TimeOfDay, 9);
    }

    [Fact]
    public void Many_small_steps_do_not_drift()
    {
        // A day at 60 fps with a 4-minute day length: 14,400 frames.
        var clock = new GameClock(startHour: 0, hoursPerRealSecond: 0.1);
        for (var i = 0; i < 14_400; i++)
        {
            clock.AdvanceHours(clock.ToGameHours(1.0 / 60.0));
        }
        // 14,400 additions of 1/600 h: the total is still 24 h to well under a game second.
        Assert.Equal(24.0, clock.TotalHours, 6);
    }

    [Fact]
    public void Paused_clock_reports_no_game_time()
    {
        var clock = new GameClock { Paused = true };
        Assert.Equal(0.0, clock.ToGameHours(10));
    }

    [Fact]
    public void Set_time_of_day_keeps_the_day()
    {
        var clock = new GameClock(startHour: 10);
        clock.AdvanceHours(30); // day 1, 16:00
        clock.SetTimeOfDay(3);
        Assert.Equal(1, clock.Day);
        Assert.Equal(3.0, clock.TimeOfDay, 9);
        clock.SetTimeOfDay(-1); // wraps within the day
        Assert.Equal(23.0, clock.TimeOfDay, 9);
        Assert.Equal(1, clock.Day);
    }

    [Theory]
    [InlineData(10.0, 12.0, 2.0)]
    [InlineData(22.0, 6.0, 8.0)]
    [InlineData(6.0, 6.0, 0.0)]
    public void Hours_until_looks_forward_around_the_day(double now, double target, double expected)
    {
        Assert.Equal(expected, new GameClock(now).HoursUntil(target), 9);
    }

    [Fact]
    public void Rejects_invalid_input()
    {
        var clock = new GameClock();
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.AdvanceHours(-1));
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.AdvanceHours(double.PositiveInfinity));
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.ToGameHours(-0.1));
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.HoursPerRealSecond = -2);
        Assert.Throws<ArgumentOutOfRangeException>(() => new GameClock(hoursPerRealSecond: double.NaN));
    }
}
