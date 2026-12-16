using CharacterAnimator.Core.Clips;

namespace CharacterAnimator.Core.StateMachine;

/// <summary>A node of the graph: a motion plus its outgoing transitions in priority order.</summary>
public sealed class StateDefinition
{
    internal StateDefinition(string name, Motion motion, int blendParameter, float speed, string? tag, Transition[] transitions)
    {
        Name = name;
        Motion = motion;
        BlendParameter = blendParameter;
        Speed = speed;
        Tag = tag;
        Outgoing = transitions;
    }

    public string Name { get; }
    public Motion Motion { get; }

    /// <summary>Playback rate multiplier.</summary>
    public float Speed { get; }

    /// <summary>A free-form category so gameplay can ask "is this a rooted state?" without listing state names.</summary>
    public string? Tag { get; }
    public IReadOnlyList<Transition> Transitions => Outgoing;

    /// <summary>Index of the parameter feeding the motion's blend, or -1.</summary>
    internal int BlendParameter { get; }

    /// <summary>The same transitions as an array: the animator loops over it every step without allocating an enumerator.</summary>
    internal Transition[] Outgoing { get; }
}

/// <summary>
/// The complete, immutable state graph. It holds no playback state, so a hundred characters can
/// share one definition and each own only a small <see cref="Animator"/>. Create one with
/// <see cref="AnimatorBuilder"/>.
/// </summary>
public sealed class AnimatorDefinition
{
    private readonly Dictionary<string, int> _parameterIndices;
    private readonly Dictionary<string, int> _stateIndices;

    internal AnimatorDefinition(
        ParameterDefinition[] parameters, StateDefinition[] states, Transition[] anyStateTransitions, int defaultState)
    {
        Parameters = parameters;
        States = states;
        AnyState = anyStateTransitions;
        DefaultState = defaultState;
        _parameterIndices = Index(parameters.Select(p => p.Name));
        _stateIndices = Index(states.Select(s => s.Name));
    }

    public IReadOnlyList<ParameterDefinition> Parameters { get; }
    public IReadOnlyList<StateDefinition> States { get; }

    /// <summary>Transitions tested from every state, before that state's own.</summary>
    public IReadOnlyList<Transition> AnyStateTransitions => AnyState;
    public int DefaultState { get; }

    internal Transition[] AnyState { get; }

    public int ParameterIndex(string name) => _parameterIndices.TryGetValue(name, out var index)
        ? index
        : throw new KeyNotFoundException($"The animator has no parameter '{name}'.");

    public int StateIndex(string name) => _stateIndices.TryGetValue(name, out var index)
        ? index
        : throw new KeyNotFoundException($"The animator has no state '{name}'.");

    private static Dictionary<string, int> Index(IEnumerable<string> names) =>
        names.Select((name, index) => (name, index)).ToDictionary(x => x.name, x => x.index, StringComparer.Ordinal);
}
