using CharacterAnimator.Core.Character;
using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.Rendering;
using CharacterAnimator.Core.Simulation;
using CharacterAnimator.Core.StateMachine;
using States = CharacterAnimator.Core.Character.FighterGraph.States;

namespace CharacterAnimator.Core.Tests;

/// <summary>The real graph, driven by player input through the demo session.</summary>
public class FighterTests
{
    private const float Dt = FixedStepper.StepSeconds;

    private readonly DemoSession _session = new(seed: 1);

    private string State => _session.Fighter.Animator.CurrentState.Name;

    private void Run(float seconds, FighterInput held = default)
    {
        for (var i = 0; i < (int)MathF.Round(seconds / Dt); i++)
        {
            _session.Update(Dt, held);
        }
    }

    /// <summary>Press on one frame, then keep holding the rest of the input; returns the states entered.</summary>
    private List<string> Trace(float seconds, FighterInput press)
    {
        var states = new List<string> { State };
        var input = press;
        for (var i = 0; i < (int)MathF.Round(seconds / Dt); i++)
        {
            _session.Update(Dt, input);
            input = press.WithoutPresses();
            if (State != states[^1])
            {
                states.Add(State);
            }
        }
        return states;
    }

    [Fact]
    public void JumpPlaysRiseFallLandAndReturns() => Assert.Equal(
        new[] { States.Locomotion, States.Rise, States.Fall, States.Land, States.Locomotion },
        Trace(1.5f, new FighterInput(JumpPressed: true)));

    [Fact]
    public void WalkingOffTheLedgeFallsWithoutRising()
    {
        // Walk up to the ledge, jump onto it, then keep going off the far side.
        Run(2.6f, new FighterInput(MoveX: 1f));
        Trace(0.9f, new FighterInput(MoveX: 1f, JumpPressed: true));
        Assert.Equal(Stage.LedgeY, _session.Fighter.Feet.Y);

        var states = Trace(2.5f, new FighterInput(MoveX: 1f));
        Assert.Equal(Stage.FloorY, _session.Fighter.Feet.Y);
        Assert.Contains(States.Fall, states);
        Assert.DoesNotContain(States.Rise, states);
    }

    [Fact]
    public void SingleAttackReturnsToLocomotionAndHitsOnce()
    {
        Run(0.9f, new FighterInput(MoveX: 1f)); // Into sword range of the dummy.
        Run(0.2f);
        Assert.Equal(new[] { States.Locomotion, States.Slash, States.Locomotion }, Trace(1f, new FighterInput(AttackPressed: true)));
        Assert.Equal(1, _session.Dummy.Hits);
    }

    [Fact]
    public void HitLandsOnTheHitFrameNotOnThePress()
    {
        Run(0.9f, new FighterInput(MoveX: 1f));
        Run(0.2f);
        Trace(0.1f, new FighterInput(AttackPressed: true));
        Assert.Equal(0, _session.Dummy.Hits);
        Run(0.1f);
        Assert.Equal(1, _session.Dummy.Hits);
    }

    [Fact]
    public void PressingAgainDuringTheSwingChainsTheCombo()
    {
        Trace(0.15f, new FighterInput(AttackPressed: true));
        var states = Trace(1f, new FighterInput(AttackPressed: true));
        Assert.Equal(new[] { States.Slash, States.Uppercut, States.Locomotion }, states);
    }

    [Fact]
    public void AnAttackPressedJustBeforeLandingComesOutOnLanding()
    {
        Trace(0.6f, new FighterInput(JumpPressed: true));
        Assert.Equal(States.Fall, State);
        var states = Trace(0.3f, new FighterInput(AttackPressed: true));
        Assert.Equal(new[] { States.Fall, States.Land, States.Slash }, states);
    }

    [Fact]
    public void RootedStatesIgnoreMovementAndJumping()
    {
        Trace(0.1f, new FighterInput(AttackPressed: true));
        var x = _session.Fighter.Feet.X;
        Trace(0.1f, new FighterInput(MoveX: 1f, JumpPressed: true));
        Assert.Equal(x, _session.Fighter.Feet.X);
        Assert.True(_session.Fighter.Grounded);
    }

    [Fact]
    public void HurtInterruptsAnAttackBeforeItConnects()
    {
        Run(0.9f, new FighterInput(MoveX: 1f));
        Run(0.2f);
        Trace(0.08f, new FighterInput(AttackPressed: true));
        Trace(1f, new FighterInput(HurtPressed: true));
        Assert.Equal(0, _session.Dummy.Hits);
        Assert.Equal(States.Locomotion, State);
    }

    [Fact]
    public void DeathOutranksHurtHoldsAndCanBeUndone()
    {
        Trace(0.1f, new FighterInput(HurtPressed: true, ToggleAlivePressed: true));
        Assert.Equal(States.Death, State);
        Run(5f, new FighterInput(MoveX: 1f));
        Trace(0.5f, new FighterInput(HurtPressed: true, AttackPressed: true));
        Assert.Equal(States.Death, State);
        Assert.Equal(-90.0, _session.Fighter.Animator.Pose.Get(Channel.BodyTilt), 2);

        Trace(1f, new FighterInput(ToggleAlivePressed: true));
        Assert.Equal(States.Locomotion, State);
    }

    [Fact]
    public void CrouchHoldsWhileTheButtonIsDown()
    {
        Run(1f, new FighterInput(MoveX: 1f, Crouch: true));
        Assert.Equal(States.Crouch, State);
        Assert.Equal(0f, _session.Fighter.Velocity.X);
        Run(0.1f);
        Assert.Equal(States.Locomotion, State);
    }

    [Fact]
    public void StandingStillEventuallyFidgets()
    {
        Run(3.9f);
        Assert.Equal(States.Locomotion, State);
        Assert.Contains(States.Fidget, Trace(4.3f, default));
    }

    [Fact]
    public void RunningTakesStepsFasterThanWalking()
    {
        int StepsIn(bool run)
        {
            var session = new DemoSession(1);
            var count = 0;
            for (var i = 0; i < 180; i++)
            {
                session.Update(Dt, new FighterInput(1f, run));
                count += session.Fighter.Animator.CountMarkers(FighterClips.Markers.Footstep);
            }
            return count;
        }
        Assert.InRange(StepsIn(run: false), 3, 4); // 1.5 s at 0.8 s per two steps.
        Assert.InRange(StepsIn(run: true), 5, 6); // 1.5 s at 0.52 s per two steps.
    }

    [Fact]
    public void APressInAFrameTooShortToStepIsKept()
    {
        _session.Update(Dt / 4f, new FighterInput(AttackPressed: true));
        Assert.Equal(States.Locomotion, State);
        _session.Update(Dt, default);
        Assert.Equal(States.Slash, State);
    }

    [Fact]
    public void FrameRateDoesNotChangeTheOutcome()
    {
        // The same 2 s of input, delivered in frames of 1, 2, 4 and 8 steps.
        (Vec2 Feet, string State, double Time, Pose Pose) Play(int stepsPerFrame)
        {
            var session = new DemoSession(5);
            for (var step = 0; step < 240; step += stepsPerFrame)
            {
                var input = new FighterInput(step < 160 ? 1f : 0f, Run: true, JumpPressed: step == 80, AttackPressed: step == 160);
                session.Update(Dt * stepsPerFrame * 1.00001f, input);
            }
            var animator = session.Fighter.Animator;
            return (session.Fighter.Feet, animator.CurrentState.Name, animator.NormalizedTime, animator.Pose);
        }

        var expected = Play(1);
        foreach (var stepsPerFrame in new[] { 2, 4, 8 })
        {
            var actual = Play(stepsPerFrame);
            Assert.Equal(expected.Feet, actual.Feet);
            Assert.Equal(expected.State, actual.State);
            Assert.Equal(expected.Time, actual.Time);
            Assert.Equal(0f, Pose.MaxDifference(expected.Pose, actual.Pose));
        }
    }

    [Fact]
    public void SlowMotionOnlyStretchesTime()
    {
        _session.SlowMotion = true;
        Run(1f, new FighterInput(MoveX: 1f));
        Assert.InRange(_session.Fighter.Feet.X - 250f, 5f, 30f);
    }

    [Fact]
    public void RandomMashingNeverMakesThePosePop()
    {
        var (blended, visited) = LargestPoseChange(blending: true, steps: 60_000);
        var (cut, _) = LargestPoseChange(blending: false, steps: 60_000);

        Assert.Equal(_session.Graph.States.Count, visited);
        // The fastest blend (into Hurt) takes 0.04 s, about 5 steps, so even a raised arm swinging
        // all the way down moves a fraction of its range per step. A cut moves all of it at once.
        Assert.True(blended < 50f, $"With blending the largest change in one 1/120 s step was {blended} degrees.");
        Assert.True(cut > 120f, $"Without blending it should pop, but the largest change was only {cut} degrees.");
    }

    /// <summary>Mash random buttons and return the largest joint change in one step, and how many states were seen.</summary>
    private static (float Change, int StatesVisited) LargestPoseChange(bool blending, int steps)
    {
        var random = new Random(99);
        var session = new DemoSession(2);
        var animator = session.Fighter.Animator;
        animator.BlendingEnabled = blending;
        var held = default(FighterInput);
        var visited = new HashSet<string>();
        var previous = animator.Pose;
        var largest = 0f;
        for (var i = 0; i < steps; i++)
        {
            if (random.Next(40) == 0)
            {
                held = new FighterInput(random.Next(-1, 2), random.Next(2) == 0, random.Next(4) == 0);
            }
            if (i % 12_000 > 10_000)
            {
                held = default; // Long enough to get bored.
            }
            session.Update(Dt, held with
            {
                JumpPressed = held != default && random.Next(50) == 0,
                AttackPressed = held != default && random.Next(30) == 0,
                HurtPressed = held != default && random.Next(120) == 0,
                ToggleAlivePressed = animator.CurrentState.Name == States.Death ? random.Next(60) == 0 : held != default && random.Next(600) == 0,
            });
            visited.Add(animator.CurrentState.Name);
            largest = MathF.Max(largest, Pose.MaxDifference(previous, animator.Pose));
            previous = animator.Pose;
        }
        return (largest, visited.Count);
    }

    [Fact]
    public void SteppingTheAnimatorDoesNotAllocate()
    {
        var animator = new Animator(FighterGraph.Build());
        void Cycle()
        {
            for (var i = 0; i < 600; i++)
            {
                animator.Parameters.SetFloat(FighterGraph.Params.Speed, i % 340);
                if (i % 50 == 0)
                {
                    animator.Parameters.SetTrigger(FighterGraph.Params.Attack);
                }
                if (i % 170 == 0)
                {
                    animator.Parameters.SetTrigger(FighterGraph.Params.Hurt);
                }
                animator.Step(Dt);
            }
        }

        Cycle(); // Warm up: JIT, and the event list growing to its final size.
        var before = GC.GetAllocatedBytesForCurrentThread();
        Cycle();
        Assert.Equal(0L, GC.GetAllocatedBytesForCurrentThread() - before);
    }

    [Fact]
    public void TheSceneDrawsInEveryState()
    {
        var presses = new[]
        {
            default, new FighterInput(Crouch: true), new FighterInput(AttackPressed: true),
            new FighterInput(HurtPressed: true), new FighterInput(JumpPressed: true), new FighterInput(ToggleAlivePressed: true),
        };
        foreach (var press in presses)
        {
            for (var i = 0; i < 60; i++)
            {
                _session.Update(Dt, i == 0 ? press : press.WithoutPresses());
                var canvas = new RecordingCanvas();
                SceneRenderer.Draw(canvas, _session);
                Assert.True(canvas.Rects > 100 && canvas.Lines > 12 && canvas.AllFinite);
            }
        }
    }

    [Fact]
    public void TheFontCoversEverythingTheHudShows()
    {
        var names = _session.Graph.States.Select(s => s.Name).Concat(_session.Graph.Parameters.Select(p => p.Name));
        Assert.All(string.Concat(names).Concat("0123456789->:/"), c => Assert.True(PixelFont.Supports(c), $"No glyph for '{c}'."));
    }

    [Fact]
    public void StepperDropsTimeItCannotCatchUpOn()
    {
        var stepper = new FixedStepper();
        Assert.Equal(0, stepper.Advance(Dt * 0.6f));
        Assert.Equal(1, stepper.Advance(Dt * 0.6f));
        Assert.Equal(FixedStepper.MaxStepsPerFrame, stepper.Advance(10f));
        Assert.Throws<ArgumentOutOfRangeException>(() => stepper.Advance(-1f));
    }
}
