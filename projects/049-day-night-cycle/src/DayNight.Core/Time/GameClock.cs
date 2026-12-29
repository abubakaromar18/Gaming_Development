namespace DayNight.Core.Time;

/// <summary>
/// In-game time of day, decoupled from real time by a scale factor. The clock never reads the
/// wall clock: the host passes the real seconds that elapsed each frame.
/// </summary>
/// <remarks>
/// Time is stored as total game hours since day 0 in a double, so the day counter and the
/// hour can never disagree, and a double keeps sub-millisecond precision for centuries of
/// game time.
/// </remarks>
public sealed class GameClock
{
    private double _totalHours;
    private double _hoursPerRealSecond;

    /// <param name="startHour">Hour of day 0 the clock starts at.</param>
    /// <param name="hoursPerRealSecond">Time scale. 0.1 means a 24-hour day lasts 4 real minutes.</param>
    public GameClock(double startHour = 6.0, double hoursPerRealSecond = 0.1)
    {
        HoursPerRealSecond = hoursPerRealSecond;
        _totalHours = KeyframeTrack<double>.Wrap(startHour);
    }

    /// <summary>Hour of the current day, in [0, 24).</summary>
    public double TimeOfDay => _totalHours - Day * KeyframeTrack<double>.HoursPerDay;

    /// <summary>Whole days completed since the clock started (day 0 is the first).</summary>
    public int Day => (int)Math.Floor(_totalHours / KeyframeTrack<double>.HoursPerDay);

    public double TotalHours => _totalHours;

    public bool Paused { get; set; }

    public double HoursPerRealSecond
    {
        get => _hoursPerRealSecond;
        set
        {
            if (!double.IsFinite(value) || value < 0)
            {
                throw new ArgumentOutOfRangeException(nameof(value), "Time scale must be a finite, non-negative number.");
            }
            _hoursPerRealSecond = value;
        }
    }

    /// <summary>The game hours that <paramref name="realSeconds"/> of real time are worth right now (0 while paused).</summary>
    public double ToGameHours(double realSeconds)
    {
        if (!double.IsFinite(realSeconds) || realSeconds < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(realSeconds), "Elapsed time must be a finite, non-negative number.");
        }
        return Paused ? 0.0 : realSeconds * _hoursPerRealSecond;
    }

    /// <summary>Moves the clock forward by game hours, crossing midnight as many times as needed.</summary>
    public void AdvanceHours(double hours)
    {
        if (!double.IsFinite(hours) || hours < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(hours), "Time only moves forward; hours must be finite and non-negative.");
        }
        _totalHours += hours;
    }

    /// <summary>Sets the hour within the current day (for scrubbing); the day counter is kept.</summary>
    public void SetTimeOfDay(double hour) =>
        _totalHours = Day * KeyframeTrack<double>.HoursPerDay + KeyframeTrack<double>.Wrap(hour);

    /// <summary>Game hours until the clock next reads <paramref name="hour"/>; 0 if it reads it now.</summary>
    public double HoursUntil(double hour) => KeyframeTrack<double>.Wrap(KeyframeTrack<double>.Wrap(hour) - TimeOfDay);
}
