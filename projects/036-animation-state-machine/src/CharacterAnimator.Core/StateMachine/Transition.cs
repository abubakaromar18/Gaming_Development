namespace CharacterAnimator.Core.StateMachine;

public enum Comparison
{
    /// <summary>Float parameter &gt; threshold.</summary>
    Greater,

    /// <summary>Float parameter &lt;= threshold: the exact opposite of <see cref="Greater"/>, so a pair has no gap.</summary>
    AtMost,
    IsTrue,
    IsFalse,
    Triggered,
}

/// <summary>One test against a parameter, resolved to its index when the graph is built.</summary>
public readonly record struct Condition(int Parameter, Comparison Comparison, float Threshold)
{
    internal bool IsMet(ParameterSet parameters)
    {
        var value = parameters[Parameter];
        return Comparison switch
        {
            Comparison.Greater => value > Threshold,
            Comparison.AtMost => value <= Threshold,
            Comparison.IsTrue or Comparison.Triggered => value != 0f,
            Comparison.IsFalse => value == 0f,
            _ => throw new InvalidOperationException($"Unknown comparison {Comparison}."),
        };
    }
}

/// <summary>Which transitions may cut in while a blend is still running.</summary>
[Flags]
public enum Interruption
{
    /// <summary>The blend always finishes.</summary>
    None = 0,

    /// <summary>Any-state transitions, such as getting hurt.</summary>
    AnyState = 1,

    /// <summary>Other transitions of the state being left ("I changed my mind").</summary>
    Source = 2,

    /// <summary>Transitions of the state being entered (a chain such as rise, then fall).</summary>
    Destination = 4,
}

/// <summary>How the destination's weight grows over the blend.</summary>
public enum BlendCurve
{
    Linear,

    /// <summary>Starts and ends gently. Better for long blends; on very short ones it just adds latency.</summary>
    SmoothStep,
}

/// <summary>A directed edge of the graph. Immutable; all conditions must hold for it to fire.</summary>
public sealed class Transition
{
    internal Transition(
        int target, Condition[] conditions, float? exitTime, float blendSeconds, BlendCurve curve,
        float startOffset, Interruption interruption, bool allowSelf)
    {
        Target = target;
        Conditions = conditions;
        ExitTime = exitTime;
        BlendSeconds = blendSeconds;
        Curve = curve;
        StartOffset = startOffset;
        Interruption = interruption;
        AllowSelf = allowSelf;
    }

    /// <summary>Index of the destination state.</summary>
    public int Target { get; }
    public IReadOnlyList<Condition> Conditions { get; }

    /// <summary>
    /// Normalized time the source must have reached. In a looping state a value below 1 is a
    /// point in the cycle and only passes on the step that crosses it. In a one-shot it is a
    /// minimum, so the transition stays open from then on, like a combo window.
    /// </summary>
    public float? ExitTime { get; }
    public float BlendSeconds { get; }
    public BlendCurve Curve { get; }

    /// <summary>Normalized time at which the destination starts playing.</summary>
    public float StartOffset { get; }
    public Interruption Interruption { get; }

    /// <summary>Any-state transitions only: may restart the state it leads to.</summary>
    public bool AllowSelf { get; }

    internal bool ConditionsMet(ParameterSet parameters)
    {
        // Indexed loop: enumerating through the interface would allocate on every test.
        for (var i = 0; i < Conditions.Count; i++)
        {
            if (!Conditions[i].IsMet(parameters))
            {
                return false;
            }
        }
        return true;
    }

    internal void ConsumeTriggers(ParameterSet parameters)
    {
        for (var i = 0; i < Conditions.Count; i++)
        {
            if (Conditions[i].Comparison == Comparison.Triggered)
            {
                parameters.Consume(Conditions[i].Parameter);
            }
        }
    }
}
