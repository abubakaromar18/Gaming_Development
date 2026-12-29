using DayNight.Core.Lighting;
using DayNight.Core.Randomness;
using DayNight.Core.Sky;
using DayNight.Core.Time;
using DayNight.Core.World;

namespace DayNight.Core.Simulation;

/// <summary>
/// Ties the clock, the lighting profile, the sun path and the lamps together. The host calls
/// <see cref="Update"/> once per frame with real elapsed seconds; everything a renderer needs
/// is then readable as plain state.
/// </summary>
public sealed class DayNightWorld
{
    /// <summary>
    /// Largest slice of game time evaluated at once. A long frame at a high time scale (or a
    /// jump of several hours) is split into slices this size, so no phase change or lamp
    /// switch is skipped over. It must be shorter than the shortest phase (the twilight).
    /// </summary>
    public const double MaxStepHours = 0.25;

    private readonly SunPath _sunPath;

    public DayNightWorld(DayNightProfile profile, Landscape landscape, GameClock clock)
    {
        Profile = profile ?? throw new ArgumentNullException(nameof(profile));
        Landscape = landscape ?? throw new ArgumentNullException(nameof(landscape));
        Clock = clock ?? throw new ArgumentNullException(nameof(clock));
        if (profile.TwilightHours <= MaxStepHours)
        {
            throw new ArgumentException($"Twilight must be longer than the {MaxStepHours} h simulation step.", nameof(profile));
        }

        _sunPath = new SunPath(profile.SunriseHour, profile.SunsetHour);
        Lamps = new LampController(landscape.Lamps, profile.LampHysteresis);
        Refresh();
        Phase = profile.PhaseAt(clock.TimeOfDay);
        Lamps.Settle(Atmosphere.Ambient.Luminance);
    }

    /// <summary>The usual setup: the temperate profile and a landscape generated from <paramref name="seed"/>.</summary>
    public static DayNightWorld Create(ulong seed, double startHour = 6.0, double hoursPerRealSecond = 0.1)
    {
        var profile = Profiles.Temperate();
        var landscape = Landscape.Generate(new Rng(seed), profile.LampOnLuminance);
        return new DayNightWorld(profile, landscape, new GameClock(startHour, hoursPerRealSecond));
    }

    public event Action<PhaseChange>? PhaseChanged;

    public DayNightProfile Profile { get; }

    public Landscape Landscape { get; }

    public GameClock Clock { get; }

    public LampController Lamps { get; }

    public DayPhase Phase { get; private set; }

    public Atmosphere Atmosphere { get; private set; }

    public CelestialPosition Sun { get; private set; }

    public CelestialPosition Moon { get; private set; }

    /// <summary>Real seconds simulated so far. Drives effects that should not speed up with the clock, such as twinkling.</summary>
    public double RealSeconds { get; private set; }

    /// <summary>Advances by one frame of real time.</summary>
    public void Update(double realSeconds)
    {
        var hours = Clock.ToGameHours(realSeconds);
        RealSeconds += realSeconds;

        var slices = Math.Max(1, (int)Math.Ceiling(hours / MaxStepHours));
        var hoursPerSlice = hours / slices;
        var secondsPerSlice = (float)(realSeconds / slices);
        for (var i = 0; i < slices; i++)
        {
            Clock.AdvanceHours(hoursPerSlice);
            Refresh();
            UpdatePhase();
            Lamps.Update(Atmosphere.Ambient.Luminance, secondsPerSlice);
        }
    }

    /// <summary>
    /// Runs the clock forward to the next time it reads <paramref name="hour"/>, raising every
    /// phase change on the way, then settles the lamps so they do not visibly fade after the jump.
    /// </summary>
    public void SkipTo(double hour)
    {
        var remaining = Clock.HoursUntil(hour);
        while (remaining > 0)
        {
            var step = Math.Min(remaining, MaxStepHours);
            Clock.AdvanceHours(step);
            remaining -= step;
            Refresh();
            UpdatePhase();
            Lamps.Update(Atmosphere.Ambient.Luminance, 0f);
        }
        Lamps.Settle(Atmosphere.Ambient.Luminance);
    }

    /// <summary>
    /// Sets the hour directly, forwards or backwards (for scrubbing). Raises at most one
    /// phase change; lamps keep fading in real time so scrubbing looks continuous.
    /// </summary>
    public void Scrub(double hour)
    {
        Clock.SetTimeOfDay(hour);
        Refresh();
        UpdatePhase();
    }

    private void Refresh()
    {
        var hour = Clock.TimeOfDay;
        Atmosphere = Profile.Atmosphere.Evaluate(hour);
        Sun = _sunPath.SunAt(hour);
        Moon = _sunPath.MoonAt(hour);
    }

    private void UpdatePhase()
    {
        var phase = Profile.PhaseAt(Clock.TimeOfDay);
        if (phase == Phase)
        {
            return;
        }
        var change = new PhaseChange(Phase, phase, Clock.Day, Clock.TimeOfDay);
        Phase = phase;
        PhaseChanged?.Invoke(change);
    }
}
