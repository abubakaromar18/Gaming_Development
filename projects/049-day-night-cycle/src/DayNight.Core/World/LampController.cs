namespace DayNight.Core.World;

/// <summary>
/// Switches lamps with hysteresis and fades them in and out. Each lamp switches on when the
/// ambient light drops below its own threshold and off only once the light rises a margin
/// above it. Without that margin, a lamp whose threshold sits right at the current light
/// level flickers on and off every frame as the value wobbles across it.
/// </summary>
public sealed class LampController
{
    private readonly IReadOnlyList<LampSpec> _specs;
    private readonly bool[] _on;
    private readonly float[] _brightness;

    /// <param name="fadeSeconds">Real seconds a lamp takes to go from off to fully lit.</param>
    public LampController(IReadOnlyList<LampSpec> specs, float hysteresis, float fadeSeconds = 0.6f)
    {
        _specs = specs ?? throw new ArgumentNullException(nameof(specs));
        if (!float.IsFinite(hysteresis) || hysteresis < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(hysteresis), "Hysteresis must be non-negative.");
        }
        if (!float.IsFinite(fadeSeconds) || fadeSeconds <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(fadeSeconds), "Fade time must be positive.");
        }
        Hysteresis = hysteresis;
        FadeSeconds = fadeSeconds;
        _on = new bool[specs.Count];
        _brightness = new float[specs.Count];
    }

    public float Hysteresis { get; }

    public float FadeSeconds { get; }

    public int Count => _specs.Count;

    public bool IsOn(int lamp) => _on[lamp];

    /// <summary>0 (dark) to 1 (fully lit), including the fade.</summary>
    public float Brightness(int lamp) => _brightness[lamp];

    public int LitCount => _on.Count(on => on);

    /// <summary>Re-evaluates every switch against the ambient light, then fades by <paramref name="realSeconds"/>.</summary>
    public void Update(float ambientLuminance, float realSeconds)
    {
        if (!float.IsFinite(realSeconds) || realSeconds < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(realSeconds), "Elapsed time must be finite and non-negative.");
        }

        var step = realSeconds / FadeSeconds;
        for (var i = 0; i < _specs.Count; i++)
        {
            Switch(i, ambientLuminance);
            var target = _on[i] ? 1f : 0f;
            _brightness[i] = MoveToward(_brightness[i], target, step);
        }
    }

    /// <summary>Switches every lamp and skips the fade: used after a time jump, where a fade would look like lag.</summary>
    public void Settle(float ambientLuminance)
    {
        for (var i = 0; i < _specs.Count; i++)
        {
            Switch(i, ambientLuminance);
            _brightness[i] = _on[i] ? 1f : 0f;
        }
    }

    private void Switch(int i, float luminance)
    {
        var threshold = _specs[i].OnThreshold;
        if (!_on[i] && luminance < threshold)
        {
            _on[i] = true;
        }
        else if (_on[i] && luminance > threshold + Hysteresis)
        {
            _on[i] = false;
        }
    }

    private static float MoveToward(float value, float target, float maxDelta) =>
        value < target ? MathF.Min(value + maxDelta, target) : MathF.Max(value - maxDelta, target);
}
