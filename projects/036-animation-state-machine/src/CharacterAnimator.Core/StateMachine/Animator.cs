using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.StateMachine;

public enum AnimatorEventKind
{
    StateExited,
    StateEntered,

    /// <summary>Playback crossed a <see cref="ClipEvent"/>.</summary>
    ClipMarker,
}

/// <param name="Kind">What happened.</param>
/// <param name="State">The state it happened in.</param>
/// <param name="Marker">The clip event's name for <see cref="AnimatorEventKind.ClipMarker"/>, otherwise null.</param>
public readonly record struct AnimatorEvent(AnimatorEventKind Kind, string State, string? Marker = null);

/// <summary>
/// One character's playback of a shared <see cref="AnimatorDefinition"/>.
/// </summary>
/// <remarks>
/// <para>
/// The logical state changes the moment a transition starts, and only the picture lags behind
/// while the two poses crossfade. Gameplay that asks "am I attacking?" gets a yes on the same
/// step, so longer blends never make the controls slower.
/// </para>
/// <para>
/// If a new transition cuts into a running blend, the blended pose of that instant is frozen and
/// becomes the new source. The pose therefore stays continuous through any number of
/// interruptions, at a fixed cost: never more than two motions are sampled per step.
/// </para>
/// </remarks>
public sealed class Animator
{
    /// <summary>A playing state. Time counts up past 1; double keeps an hour-long idle precise.</summary>
    private struct Playback
    {
        public int State;
        public double Time;
        public double PreviousTime;

        /// <summary>True until the first advance, so that an event exactly at the start offset still fires.</summary>
        public bool Fresh;

        public static Playback Start(int state, double offset) =>
            new() { State = state, Time = offset, PreviousTime = offset, Fresh = true };
    }

    private readonly List<AnimatorEvent> _events = new();
    private Playback _current;
    private Playback _source;
    private Pose _frozenSource;
    private bool _sourceIsFrozen;
    private Transition? _transition;
    private float _blendElapsed;
    private Pose _pose;

    public Animator(AnimatorDefinition definition)
    {
        Definition = definition ?? throw new ArgumentNullException(nameof(definition));
        Parameters = new ParameterSet(definition);
        _current = Playback.Start(definition.DefaultState, 0.0);
        _pose = EvaluatePose();
    }

    public AnimatorDefinition Definition { get; }
    public ParameterSet Parameters { get; }

    /// <summary>The blended result of the last step.</summary>
    public Pose Pose => _pose;

    /// <summary>The logical state: during a blend, this is already the destination.</summary>
    public StateDefinition CurrentState => Definition.States[_current.State];

    /// <summary>Normalized time of <see cref="CurrentState"/>; the integer part counts completed loops.</summary>
    public double NormalizedTime => _current.Time;

    public bool IsBlending => _transition is not null;

    /// <summary>The state fading out, or null when not blending or when fading from a frozen pose.</summary>
    public StateDefinition? FadingState => IsBlending && !_sourceIsFrozen ? Definition.States[_source.State] : null;

    /// <summary>Weight of <see cref="CurrentState"/> in the pose, from 0 to 1.</summary>
    public float BlendWeight
    {
        get
        {
            if (_transition is null)
            {
                return 1f;
            }
            var t = _blendElapsed / _transition.BlendSeconds;
            return _transition.Curve == BlendCurve.SmoothStep ? t * t * (3f - 2f * t) : t;
        }
    }

    /// <summary>Turn off to make every transition a hard cut and see what the blends were hiding.</summary>
    public bool BlendingEnabled { get; set; } = true;

    /// <summary>What happened during the last <see cref="Step"/>. The list is reused, so read it before the next one.</summary>
    public IReadOnlyList<AnimatorEvent> Events => _events;

    /// <summary>
    /// Advance playback, then take at most one transition. One per step means a cycle of
    /// always-true transitions can flicker but can't hang the game.
    /// </summary>
    public void Step(float dt)
    {
        if (!(dt >= 0f) || !float.IsFinite(dt))
        {
            throw new ArgumentOutOfRangeException(nameof(dt), dt, "Time step must be finite and not negative.");
        }

        _events.Clear();
        Advance(ref _current, dt);
        EmitMarkers();
        if (_transition is not null)
        {
            if (!_sourceIsFrozen)
            {
                Advance(ref _source, dt);
            }
            _blendElapsed += dt;
            if (_blendElapsed >= _transition.BlendSeconds)
            {
                _transition = null;
            }
        }

        if (FindTransition() is { } next)
        {
            Begin(next);
        }
        Parameters.Tick(dt);
        _pose = EvaluatePose();
    }

    private void Advance(ref Playback playback, float dt)
    {
        var state = Definition.States[playback.State];
        playback.PreviousTime = playback.Time;
        playback.Time += dt * state.Speed / state.Motion.DurationAt(BlendValue(state));
    }

    /// <summary>The first transition that can fire, in priority order: any-state, source, then current.</summary>
    private Transition? FindTransition()
    {
        var allowed = _transition?.Interruption ?? (Interruption.AnyState | Interruption.Destination);

        if ((allowed & Interruption.AnyState) != 0)
        {
            foreach (var t in Definition.AnyState)
            {
                if ((t.Target != _current.State || t.AllowSelf) && CanTake(t, _current))
                {
                    return t;
                }
            }
        }
        if (_transition is not null && !_sourceIsFrozen && (allowed & Interruption.Source) != 0)
        {
            foreach (var t in Definition.States[_source.State].Outgoing)
            {
                // The transition in progress is in this list too, and its conditions may still hold.
                if (t.Target != _current.State && CanTake(t, _source))
                {
                    return t;
                }
            }
        }
        if ((allowed & Interruption.Destination) != 0)
        {
            foreach (var t in CurrentState.Outgoing)
            {
                if (CanTake(t, _current))
                {
                    return t;
                }
            }
        }
        return null;
    }

    private bool CanTake(Transition transition, in Playback from) =>
        (transition.ExitTime is not { } exit || HasReached(exit, from)) && transition.ConditionsMet(Parameters);

    private bool HasReached(float exitTime, in Playback playback)
    {
        var loops = Definition.States[playback.State].Motion.Loops;
        return loops && exitTime < 1f
            ? LoopCrossings(exitTime, playback) > 0
            : playback.Time >= exitTime;
    }

    /// <summary>How often a looping playback passed this point of its cycle in the last advance.</summary>
    private static int LoopCrossings(float point, in Playback playback) =>
        (int)(Math.Floor(playback.Time - point) - Math.Floor(playback.PreviousTime - point));

    private void Begin(Transition transition)
    {
        transition.ConsumeTriggers(Parameters);
        _events.Add(new AnimatorEvent(AnimatorEventKind.StateExited, CurrentState.Name));

        if (_transition is not null)
        {
            _frozenSource = EvaluatePose();
            _sourceIsFrozen = true;
        }
        else
        {
            _source = _current;
            _sourceIsFrozen = false;
        }

        _current = Playback.Start(transition.Target, transition.StartOffset);
        _blendElapsed = 0f;
        _transition = BlendingEnabled && transition.BlendSeconds > 0f ? transition : null;
        _events.Add(new AnimatorEvent(AnimatorEventKind.StateEntered, CurrentState.Name));
    }

    /// <summary>
    /// Report markers crossed by the current state. The fading state stays silent: once you have
    /// left a swing, its hit frame must not land.
    /// </summary>
    private void EmitMarkers()
    {
        var state = CurrentState;
        foreach (var marker in state.Motion.DominantClip(BlendValue(state)).Events)
        {
            int count;
            if (state.Motion.Loops)
            {
                count = LoopCrossings(marker.Time, _current);
            }
            else
            {
                count = _current.PreviousTime < marker.Time && marker.Time <= _current.Time ? 1 : 0;
            }
            if (_current.Fresh && marker.Time == (float)_current.PreviousTime)
            {
                count++;
            }
            for (var i = 0; i < count; i++)
            {
                _events.Add(new AnimatorEvent(AnimatorEventKind.ClipMarker, state.Name, marker.Name));
            }
        }
        _current.Fresh = false;
    }

    private Pose EvaluatePose()
    {
        var target = Sample(_current);
        if (_transition is null)
        {
            return target;
        }
        return Pose.Lerp(_sourceIsFrozen ? _frozenSource : Sample(_source), target, BlendWeight);
    }

    private Pose Sample(in Playback playback)
    {
        var state = Definition.States[playback.State];
        return state.Motion.Sample(playback.Time, BlendValue(state));
    }

    private float BlendValue(StateDefinition state) => state.BlendParameter < 0 ? 0f : Parameters[state.BlendParameter];
}
