using CharacterAnimator.Core.Clips;

namespace CharacterAnimator.Core.StateMachine;

/// <summary>Thrown when a graph is inconsistent. Lists every problem, not just the first.</summary>
public sealed class AnimatorDefinitionException : Exception
{
    public AnimatorDefinitionException(IReadOnlyList<string> errors)
        : base("Invalid animator definition:\n - " + string.Join("\n - ", errors)) => Errors = errors;

    public IReadOnlyList<string> Errors { get; }
}

/// <summary>
/// Fluent construction of an <see cref="AnimatorDefinition"/>. States and parameters may be
/// declared in any order because names are only resolved in <see cref="Build"/>, which also
/// rejects graphs that would misbehave at runtime.
/// </summary>
public sealed class AnimatorBuilder
{
    private sealed record PendingState(string Name, Motion Motion, float Speed, string? Tag);

    private readonly List<ParameterDefinition> _parameters = new();
    private readonly List<PendingState> _states = new();
    private readonly List<TransitionBuilder> _transitions = new();

    public AnimatorBuilder Float(string name, float initial = 0f) => Add(new ParameterDefinition(name, ParameterType.Float, initial));

    public AnimatorBuilder Bool(string name, bool initial = false) => Add(new ParameterDefinition(name, ParameterType.Bool, initial ? 1f : 0f));

    /// <param name="name">Parameter name.</param>
    /// <param name="bufferSeconds">How long an unused trigger stays armed; 0 means a single step.</param>
    public AnimatorBuilder Trigger(string name, float bufferSeconds = 0f) =>
        Add(new ParameterDefinition(name, ParameterType.Trigger, BufferSeconds: bufferSeconds));

    /// <summary>Add a state. The first one added is the default state.</summary>
    public AnimatorBuilder State(string name, Motion motion, float speed = 1f, string? tag = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(name);
        ArgumentNullException.ThrowIfNull(motion);
        _states.Add(new PendingState(name, motion, speed, tag));
        return this;
    }

    public AnimatorBuilder State(string name, AnimationClip clip, float speed = 1f, string? tag = null) =>
        State(name, new ClipMotion(clip), speed, tag);

    /// <summary>Add a transition. Declaration order is priority order within a state.</summary>
    public TransitionBuilder Transition(string from, string to)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(from);
        return AddTransition(from, to);
    }

    /// <summary>Add a transition that can be taken from every state.</summary>
    public TransitionBuilder AnyStateTransition(string to) => AddTransition(null, to);

    public AnimatorDefinition Build()
    {
        var errors = new List<string>();
        var parameters = IndexNames("parameter", _parameters.Select(p => p.Name), errors);
        var states = IndexNames("state", _states.Select(s => s.Name), errors);

        foreach (var p in _parameters.Where(p => !(p.BufferSeconds >= 0f) || !float.IsFinite(p.Default)))
        {
            errors.Add($"parameter '{p.Name}' has an invalid default or buffer time");
        }
        if (_states.Count == 0)
        {
            errors.Add("there are no states");
        }

        var resolved = _transitions.Select(t => t.Resolve(states, parameters, _parameters, errors)).ToList();
        var definitions = new StateDefinition[_states.Count];
        for (var i = 0; i < definitions.Length; i++)
        {
            var state = _states[i];
            if (!(state.Speed > 0f) || !float.IsFinite(state.Speed))
            {
                errors.Add($"state '{state.Name}' needs a positive speed");
            }
            var outgoing = resolved.Where((_, t) => _transitions[t].From == state.Name).ToArray();
            definitions[i] = new StateDefinition(
                state.Name, state.Motion, ResolveBlendParameter(state, parameters, errors), state.Speed, state.Tag, outgoing);
        }
        var anyState = resolved.Where((_, t) => _transitions[t].From is null).ToArray();

        // Reachability only means something once every name resolves.
        if (errors.Count == 0)
        {
            ReportUnreachable(definitions, anyState, errors);
        }
        if (errors.Count > 0)
        {
            throw new AnimatorDefinitionException(errors);
        }
        return new AnimatorDefinition(_parameters.ToArray(), definitions, anyState, defaultState: 0);
    }

    private AnimatorBuilder Add(ParameterDefinition parameter)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(parameter.Name);
        _parameters.Add(parameter);
        return this;
    }

    private TransitionBuilder AddTransition(string? from, string to)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(to);
        var transition = new TransitionBuilder(from, to);
        _transitions.Add(transition);
        return transition;
    }

    private static Dictionary<string, int> IndexNames(string kind, IEnumerable<string> names, List<string> errors)
    {
        var indices = new Dictionary<string, int>(StringComparer.Ordinal);
        var index = 0;
        foreach (var name in names)
        {
            if (!indices.TryAdd(name, index++))
            {
                errors.Add($"{kind} '{name}' is declared twice");
            }
        }
        return indices;
    }

    private int ResolveBlendParameter(PendingState state, Dictionary<string, int> parameters, List<string> errors)
    {
        if (state.Motion.BlendParameter is not { } name)
        {
            return -1;
        }
        if (!parameters.TryGetValue(name, out var index) || _parameters[index].Type != ParameterType.Float)
        {
            errors.Add($"state '{state.Name}' blends by '{name}', which is not a float parameter");
            return -1;
        }
        return index;
    }

    private static void ReportUnreachable(StateDefinition[] states, Transition[] anyState, List<string> errors)
    {
        var reached = new HashSet<int> { 0 };
        var frontier = new Queue<int>(reached);
        foreach (var target in anyState.Select(t => t.Target).Where(reached.Add))
        {
            frontier.Enqueue(target);
        }
        while (frontier.TryDequeue(out var state))
        {
            foreach (var target in states[state].Transitions.Select(t => t.Target).Where(reached.Add))
            {
                frontier.Enqueue(target);
            }
        }
        errors.AddRange(states.Where((_, i) => !reached.Contains(i)).Select(s => $"state '{s.Name}' can never be reached"));
    }
}
