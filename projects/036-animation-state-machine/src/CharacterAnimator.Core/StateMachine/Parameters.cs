namespace CharacterAnimator.Core.StateMachine;

public enum ParameterType
{
    Float,
    Bool,

    /// <summary>A bool that is cleared by the transition that uses it, for one-off requests like "attack".</summary>
    Trigger,
}

/// <param name="Name">Unique name that gameplay code and conditions refer to.</param>
/// <param name="Type">Which setters and conditions apply.</param>
/// <param name="Default">Initial value; bools use 0 and 1.</param>
/// <param name="BufferSeconds">
/// Triggers only: how long an unused trigger stays armed. A short buffer lets a slightly early
/// press still count, while expiring stale presses that would otherwise fire much later.
/// </param>
public sealed record ParameterDefinition(string Name, ParameterType Type, float Default = 0f, float BufferSeconds = 0f);

/// <summary>
/// The animator's inputs: a small typed blackboard. Gameplay writes facts ("speed is 140"), and
/// the graph decides what they mean. Wrong names and types throw instead of being ignored, since
/// a typo here otherwise shows up as an animation that silently never plays.
/// </summary>
public sealed class ParameterSet
{
    private readonly AnimatorDefinition _definition;

    /// <summary>Floats as-is, bools as 0/1, triggers as 1 while armed.</summary>
    private readonly float[] _values;
    private readonly float[] _armedSeconds;

    internal ParameterSet(AnimatorDefinition definition)
    {
        _definition = definition;
        _values = definition.Parameters.Select(p => p.Default).ToArray();
        _armedSeconds = new float[_values.Length];
    }

    public void SetFloat(string name, float value)
    {
        if (!float.IsFinite(value))
        {
            throw new ArgumentOutOfRangeException(nameof(value), value, $"Parameter '{name}' must be finite.");
        }
        _values[IndexOf(name, ParameterType.Float)] = value;
    }

    public void SetBool(string name, bool value) => _values[IndexOf(name, ParameterType.Bool)] = value ? 1f : 0f;

    /// <summary>Arm a trigger. Arming it again restarts its buffer.</summary>
    public void SetTrigger(string name)
    {
        var index = IndexOf(name, ParameterType.Trigger);
        _values[index] = 1f;
        _armedSeconds[index] = _definition.Parameters[index].BufferSeconds;
    }

    public void ResetTrigger(string name) => Consume(IndexOf(name, ParameterType.Trigger));

    public float GetFloat(string name) => _values[IndexOf(name, ParameterType.Float)];
    public bool GetBool(string name) => _values[IndexOf(name, ParameterType.Bool)] != 0f;
    public bool IsTriggered(string name) => _values[IndexOf(name, ParameterType.Trigger)] != 0f;

    internal float this[int index] => _values[index];

    internal void Consume(int index) => _values[index] = 0f;

    /// <summary>
    /// Expire buffered triggers. Runs after transitions are tested, so every trigger gets at
    /// least one chance to be used, even with a zero buffer.
    /// </summary>
    internal void Tick(float dt)
    {
        for (var i = 0; i < _values.Length; i++)
        {
            if (_definition.Parameters[i].Type == ParameterType.Trigger && _values[i] != 0f)
            {
                _armedSeconds[i] -= dt;
                if (_armedSeconds[i] <= 0f)
                {
                    _values[i] = 0f;
                }
            }
        }
    }

    private int IndexOf(string name, ParameterType expected)
    {
        var index = _definition.ParameterIndex(name);
        var actual = _definition.Parameters[index].Type;
        if (actual != expected)
        {
            throw new InvalidOperationException($"Parameter '{name}' is a {actual}, not a {expected}.");
        }
        return index;
    }
}
