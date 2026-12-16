using CharacterAnimator.Core.Character;
using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.StateMachine;
using Markers = CharacterAnimator.Core.Character.FighterClips.Markers;

namespace CharacterAnimator.Core.Simulation;

/// <summary>
/// Composition root of the demo: runs fixed steps and turns animation events into gameplay
/// (hits) and effects (dust, event log).
/// </summary>
public sealed class DemoSession
{
    public const int LogCapacity = 9;
    public const float SlowMotionScale = 0.15f;

    private const float SwordReach = 92f;
    private const float SwordHeight = 50f;

    private readonly FixedStepper _stepper = new();
    private readonly List<string> _log = new();
    private FighterInput _pending;

    public DemoSession(int seed)
    {
        var random = new Random(seed);
        Graph = FighterGraph.Build();
        Fighter = new Fighter(Graph, new Vec2(250f, Stage.FloorY), random);
        Dust = new DustPool(random);
    }

    public AnimatorDefinition Graph { get; }
    public Fighter Fighter { get; }
    public Dummy Dummy { get; } = new();
    public DustPool Dust { get; }
    public bool SlowMotion { get; set; }

    /// <summary>The latest animator events as text, oldest first.</summary>
    public IReadOnlyList<string> Log => _log;

    /// <summary>Advance by one rendered frame.</summary>
    public void Update(float frameSeconds, in FighterInput input)
    {
        var steps = _stepper.Advance(SlowMotion ? frameSeconds * SlowMotionScale : frameSeconds);
        _pending = input.WithPressesFrom(_pending);
        for (var i = 0; i < steps; i++)
        {
            Step(_pending);
            _pending = _pending.WithoutPresses();
        }
    }

    private void Step(in FighterInput input)
    {
        Fighter.Step(input, FixedStepper.StepSeconds);
        foreach (var e in Fighter.Animator.Events)
        {
            React(e);
        }
        Dummy.Step(FixedStepper.StepSeconds);
        Dust.Step(FixedStepper.StepSeconds);
    }

    private void React(in AnimatorEvent e)
    {
        switch (e.Kind)
        {
            case AnimatorEventKind.StateEntered:
                Record("> " + e.State);
                if (e.State == FighterGraph.States.Land)
                {
                    Dust.Burst(Fighter.Feet, 10, 110f);
                }
                break;
            case AnimatorEventKind.ClipMarker:
                Record("  " + e.Marker);
                ReactToMarker(e.Marker);
                break;
        }
    }

    private void ReactToMarker(string? marker)
    {
        switch (marker)
        {
            case Markers.Hit when SwordReachesDummy():
                Dummy.TakeHit(Fighter.Facing);
                break;
            case Markers.Footstep:
                Dust.Burst(Fighter.Feet, 2, 45f);
                break;
            case Markers.Thud:
                Dust.Burst(Fighter.Feet, 16, 140f);
                break;
        }
    }

    private bool SwordReachesDummy()
    {
        var ahead = (Dummy.X - Fighter.Feet.X) * Fighter.Facing;
        return ahead is >= 0f and <= SwordReach && Stage.FloorY - Fighter.Feet.Y <= SwordHeight;
    }

    private void Record(string line)
    {
        if (_log.Count == LogCapacity)
        {
            _log.RemoveAt(0);
        }
        _log.Add(line);
    }
}
