namespace CharacterAnimator.Core.StateMachine;

/// <summary>Fluent settings for one transition. Conditions combine with AND; declare two transitions for OR.</summary>
public sealed class TransitionBuilder
{
    private readonly List<(string Parameter, Comparison Comparison, float Threshold)> _conditions = new();
    private readonly string _to;
    private float? _exitTime;
    private float _blendSeconds = 0.1f;
    private BlendCurve _curve = BlendCurve.Linear;
    private float _startOffset;
    private Interruption _interruption = Interruption.AnyState | Interruption.Destination;
    private bool _allowSelf;

    internal TransitionBuilder(string? from, string to)
    {
        From = from;
        _to = to;
    }

    /// <summary>Source state name, or null for an any-state transition.</summary>
    internal string? From { get; }

    public TransitionBuilder WhenGreater(string parameter, float threshold) => When(parameter, Comparison.Greater, threshold);
    public TransitionBuilder WhenAtMost(string parameter, float threshold) => When(parameter, Comparison.AtMost, threshold);
    public TransitionBuilder WhenTrue(string parameter) => When(parameter, Comparison.IsTrue);
    public TransitionBuilder WhenFalse(string parameter) => When(parameter, Comparison.IsFalse);
    public TransitionBuilder WhenTriggered(string parameter) => When(parameter, Comparison.Triggered);

    /// <summary>Also require the source to have played to this normalized time; see <see cref="Transition.ExitTime"/>.</summary>
    public TransitionBuilder AfterExitTime(float normalizedTime)
    {
        _exitTime = normalizedTime;
        return this;
    }

    /// <summary>Crossfade length. 0 is a hard cut. The default is a linear 0.1 s.</summary>
    public TransitionBuilder BlendOver(float seconds, BlendCurve curve = BlendCurve.Linear)
    {
        _blendSeconds = seconds;
        _curve = curve;
        return this;
    }

    public TransitionBuilder StartingAt(float normalizedTime)
    {
        _startOffset = normalizedTime;
        return this;
    }

    /// <summary>Default: any-state transitions and the destination's own transitions.</summary>
    public TransitionBuilder InterruptibleBy(Interruption interruption)
    {
        _interruption = interruption;
        return this;
    }

    /// <summary>Let an any-state transition restart the state it leads to.</summary>
    public TransitionBuilder AllowSelf()
    {
        _allowSelf = true;
        return this;
    }

    internal Transition Resolve(
        Dictionary<string, int> states, Dictionary<string, int> parameters,
        IReadOnlyList<ParameterDefinition> definitions, List<string> errors)
    {
        var label = $"transition {From ?? "(any)"} -> {_to}";
        if (From is not null && !states.ContainsKey(From))
        {
            errors.Add($"{label} starts at an unknown state");
        }
        if (!states.TryGetValue(_to, out var target))
        {
            errors.Add($"{label} leads to an unknown state");
        }
        if (_conditions.Count == 0 && _exitTime is null)
        {
            errors.Add($"{label} has no condition and no exit time, so its source could never be seen");
        }
        if (_exitTime is { } exit && (!(exit >= 0f) || !float.IsFinite(exit)))
        {
            errors.Add($"{label} has an invalid exit time {exit}");
        }
        if (!(_blendSeconds >= 0f) || !float.IsFinite(_blendSeconds))
        {
            errors.Add($"{label} has an invalid blend time {_blendSeconds}");
        }
        if (!(_startOffset >= 0f && _startOffset <= 1f))
        {
            errors.Add($"{label} has a start offset outside [0, 1]");
        }
        if (_allowSelf && (From is not null || _conditions.All(c => c.Comparison != Comparison.Triggered)))
        {
            // A level condition would stay true and restart the state on every step.
            errors.Add($"{label} allows self-transitions, which needs an any-state transition with a trigger");
        }

        var conditions = new List<Condition>(_conditions.Count);
        foreach (var (name, comparison, threshold) in _conditions)
        {
            var expected = comparison switch
            {
                Comparison.Greater or Comparison.AtMost => ParameterType.Float,
                Comparison.Triggered => ParameterType.Trigger,
                _ => ParameterType.Bool,
            };
            if (!parameters.TryGetValue(name, out var index))
            {
                errors.Add($"{label} tests unknown parameter '{name}'");
            }
            else if (definitions[index].Type != expected)
            {
                errors.Add($"{label} tests '{name}' as a {expected}, but it is a {definitions[index].Type}");
            }
            else if (!float.IsFinite(threshold))
            {
                errors.Add($"{label} compares '{name}' with {threshold}");
            }
            else
            {
                conditions.Add(new Condition(index, comparison, threshold));
            }
        }
        return new Transition(target, conditions.ToArray(), _exitTime, _blendSeconds, _curve, _startOffset, _interruption, _allowSelf);
    }

    private TransitionBuilder When(string parameter, Comparison comparison, float threshold = 0f)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(parameter);
        _conditions.Add((parameter, comparison, threshold));
        return this;
    }
}
