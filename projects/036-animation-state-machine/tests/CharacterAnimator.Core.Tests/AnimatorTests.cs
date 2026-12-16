using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.StateMachine;

namespace CharacterAnimator.Core.Tests;

/// <summary>Transition rules and blend arithmetic on tiny graphs: A = 0°, B = 100°, C = 200° of spine.</summary>
public class AnimatorTests
{
    private const float Dt = 0.0625f; // An exact binary fraction, so step counts have no rounding.

    private static AnimatorBuilder Abc(bool oneShotA = false) => new AnimatorBuilder()
        .Float("Speed").Bool("ToB").Bool("ToC").Trigger("Go", bufferSeconds: 0.25f).Trigger("Instant")
        .State("A", TestClips.Constant("a", 0f, loops: !oneShotA))
        .State("B", TestClips.Constant("b", 100f))
        .State("C", TestClips.Constant("c", 200f));

    private static Animator Make(Action<AnimatorBuilder> transitions, bool oneShotA = false)
    {
        var graph = Abc(oneShotA);
        transitions(graph);
        return new Animator(graph.Build());
    }

    [Fact]
    public void StaysPutWhileNoConditionHolds()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenGreater("Speed", 5f); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetFloat("Speed", 5f);
        animator.Step(Dt);
        Assert.Equal("A", animator.CurrentState.Name);

        animator.Parameters.SetFloat("Speed", 5.01f);
        animator.Step(Dt);
        Assert.Equal("B", animator.CurrentState.Name);
    }

    [Fact]
    public void AllConditionsMustHold()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB").WhenFalse("ToC"); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetBool("ToB", true);
        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        Assert.Equal("A", animator.CurrentState.Name);
        animator.Parameters.SetBool("ToC", false);
        animator.Step(Dt);
        Assert.Equal("B", animator.CurrentState.Name);
    }

    [Fact]
    public void EarlierTransitionsWin()
    {
        var animator = Make(g => { g.Transition("A", "C").WhenTrue("ToB"); g.Transition("A", "B").WhenTrue("ToB"); });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        Assert.Equal("C", animator.CurrentState.Name);
    }

    [Fact]
    public void LinearBlendFollowsTheClock()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB").BlendOver(0.25f); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetBool("ToB", true);

        var spine = new List<float>();
        for (var i = 0; i < 6; i++)
        {
            animator.Step(Dt);
            spine.Add(animator.Spine());
        }
        // The logical state changes on the first step; the pose arrives 0.25 s later.
        Assert.Equal(new[] { 0f, 25f, 50f, 75f, 100f, 100f }, spine);
        Assert.False(animator.IsBlending);
    }

    [Fact]
    public void SmoothStepEasesBothEnds()
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenTrue("ToB").BlendOver(0.25f, BlendCurve.SmoothStep);
            g.Transition("B", "C").WhenTrue("ToC");
        });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.Equal(15.625, animator.Spine(), 3);
        animator.Step(Dt);
        Assert.Equal(50.0, animator.Spine(), 3);
    }

    [Fact]
    public void ZeroBlendOrDisabledBlendingIsAHardCut()
    {
        foreach (var blend in new[] { 0f, 0.5f })
        {
            var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB").BlendOver(blend); g.Transition("B", "C").WhenTrue("ToC"); });
            animator.BlendingEnabled = false;
            animator.Parameters.SetBool("ToB", true);
            animator.Step(Dt);
            Assert.Equal(100f, animator.Spine());
            Assert.Equal(1f, animator.BlendWeight);
        }
    }

    [Fact]
    public void TransitionsCanStartPartwayIntoTheDestination()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB").StartingAt(0.5f); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        Assert.Equal(0.5, animator.NormalizedTime, 6);
    }

    [Fact]
    public void LoopingExitTimeOnlyPassesAtItsPointInTheCycle()
    {
        var animator = Make(g => { g.Transition("A", "B").AfterExitTime(0.5f).WhenTrue("ToB"); g.Transition("B", "C").WhenTrue("ToC"); });
        for (var i = 0; i < 10; i++)
        {
            animator.Step(Dt); // Past 0.5 with the condition still false.
        }
        animator.Parameters.SetBool("ToB", true);
        // From 10/16 of a cycle it has to come round to 8/16 again: 14 more steps.
        Assert.Equal(14, animator.StepUntil("B", Dt));
    }

    [Fact]
    public void OneShotExitTimeStaysOpen()
    {
        var animator = Make(g => { g.Transition("A", "B").AfterExitTime(0.5f).WhenTrue("ToB"); g.Transition("B", "C").WhenTrue("ToC"); }, oneShotA: true);
        animator.Parameters.SetBool("ToB", true);
        Assert.Equal(8, animator.StepUntil("B", Dt));

        animator = Make(g => { g.Transition("A", "B").AfterExitTime(0.5f).WhenTrue("ToB"); g.Transition("B", "C").WhenTrue("ToC"); }, oneShotA: true);
        for (var i = 0; i < 12; i++)
        {
            animator.Step(Dt);
        }
        animator.Parameters.SetBool("ToB", true);
        Assert.Equal(1, animator.StepUntil("B", Dt));
    }

    [Fact]
    public void ExitTimeAboveOneCountsWholeLoops()
    {
        var animator = Make(g => { g.Transition("A", "B").AfterExitTime(2f); g.Transition("B", "C").WhenTrue("ToC"); });
        Assert.Equal(32, animator.StepUntil("B", Dt));
    }

    [Fact]
    public void TriggerIsConsumedByTheTransitionThatUsesIt()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTriggered("Go"); g.Transition("B", "C").WhenTriggered("Go"); });
        animator.Parameters.SetTrigger("Go");
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.Equal("B", animator.CurrentState.Name);
        Assert.False(animator.Parameters.IsTriggered("Go"));
    }

    [Fact]
    public void BufferedTriggerWaitsForItsMomentAndThenExpires()
    {
        Animator Blocked() => Make(g => { g.Transition("A", "B").WhenTriggered("Go").WhenTrue("ToB"); g.Transition("B", "C").WhenTrue("ToC"); });

        var early = Blocked();
        early.Parameters.SetTrigger("Go");
        early.Step(Dt);
        early.Step(Dt);
        early.Step(Dt);
        early.Parameters.SetBool("ToB", true);
        early.Step(Dt); // The fourth and last step of the 0.25 s buffer.
        Assert.Equal("B", early.CurrentState.Name);

        var late = Blocked();
        late.Parameters.SetTrigger("Go");
        for (var i = 0; i < 4; i++)
        {
            late.Step(Dt);
        }
        late.Parameters.SetBool("ToB", true);
        late.Step(Dt);
        Assert.Equal("A", late.CurrentState.Name);
    }

    [Fact]
    public void UnbufferedTriggerStillGetsOneStep()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTriggered("Instant"); g.Transition("B", "C").WhenTriggered("Instant"); });
        animator.Parameters.SetTrigger("Instant");
        animator.Step(1f);
        Assert.Equal("B", animator.CurrentState.Name);
    }

    [Fact]
    public void ResetTriggerDisarmsIt()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTriggered("Go"); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetTrigger("Go");
        animator.Parameters.ResetTrigger("Go");
        animator.Step(Dt);
        Assert.Equal("A", animator.CurrentState.Name);
    }

    [Fact]
    public void AnyStateWinsAndDoesNotRestartItself()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToC"); g.AnyStateTransition("C").WhenTrue("ToC"); });
        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        Assert.Equal("C", animator.CurrentState.Name);
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.Equal(2.0 * Dt, animator.NormalizedTime, 6);
    }

    [Fact]
    public void AllowSelfRestartsTheState()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB"); g.AnyStateTransition("C").WhenTriggered("Go").AllowSelf(); });
        animator.Parameters.SetTrigger("Go");
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.True(animator.NormalizedTime > 0.0);
        animator.Parameters.SetTrigger("Go");
        animator.Step(Dt);
        Assert.Equal("C", animator.CurrentState.Name);
        Assert.Equal(0.0, animator.NormalizedTime, 6);
    }

    [Theory]
    [InlineData(Interruption.None, "B")]
    [InlineData(Interruption.AnyState, "B")]
    [InlineData(Interruption.Source, "B")]
    [InlineData(Interruption.Destination, "C")]
    public void DestinationTransitionsCutInOnlyIfAllowed(Interruption policy, string expected)
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenTrue("ToB").BlendOver(1f).InterruptibleBy(policy);
            g.Transition("B", "C").WhenTrue("ToC");
        });
        animator.Parameters.SetBool("ToB", true);
        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.Equal(expected, animator.CurrentState.Name);
    }

    [Theory]
    [InlineData(Interruption.None, "B")]
    [InlineData(Interruption.Destination, "B")]
    [InlineData(Interruption.Source, "C")]
    public void SourceTransitionsCutInOnlyIfAllowed(Interruption policy, string expected)
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenTrue("ToB").BlendOver(1f).InterruptibleBy(policy);
            g.Transition("A", "C").WhenTrue("ToC");
        });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        animator.Step(Dt);
        Assert.Equal("B", animator.CurrentState.Name);
        Assert.Equal((double)Dt, animator.BlendWeight, 6); // A -> B still holds but must not restart itself.

        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        Assert.Equal(expected, animator.CurrentState.Name);
    }

    [Theory]
    [InlineData(Interruption.None, "B")]
    [InlineData(Interruption.AnyState, "C")]
    public void AnyStateCutsInOnlyIfAllowed(Interruption policy, string expected)
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenTrue("ToB").BlendOver(1f).InterruptibleBy(policy);
            g.AnyStateTransition("C").WhenTrue("ToC");
        });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        Assert.Equal(expected, animator.CurrentState.Name);
    }

    [Fact]
    public void InterruptingABlendContinuesFromTheFrozenMix()
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenTrue("ToB").BlendOver(0.25f);
            g.Transition("B", "C").WhenTrue("ToC").BlendOver(0.25f);
        });
        animator.Parameters.SetBool("ToB", true);
        for (var i = 0; i < 2; i++)
        {
            animator.Step(Dt);
        }
        Assert.Equal(25f, animator.Spine());
        Assert.Equal("A", animator.FadingState!.Name);

        animator.Parameters.SetBool("ToC", true);
        animator.Step(Dt);
        Assert.Equal(50f, animator.Spine()); // Where A -> B was on this step: no pop.
        Assert.Null(animator.FadingState);
        animator.Step(Dt);
        Assert.Equal(87.5f, animator.Spine()); // A quarter of the way from 50 to 200.
    }

    [Fact]
    public void EventsReportExitThenEnter()
    {
        var animator = Make(g => { g.Transition("A", "B").WhenTrue("ToB"); g.Transition("B", "C").WhenTrue("ToC"); });
        animator.Parameters.SetBool("ToB", true);
        animator.Step(Dt);
        Assert.Equal(new[]
        {
            new AnimatorEvent(AnimatorEventKind.StateExited, "A"),
            new AnimatorEvent(AnimatorEventKind.StateEntered, "B"),
        }, animator.Events);
        animator.Step(Dt);
        Assert.Empty(animator.Events);
    }

    [Fact]
    public void LoopingMarkersFireOncePerCycleIncludingTheVeryFirstFrame()
    {
        var clip = TestClips.Constant("a", 0f, 1f, true, new ClipEvent("start", 0f), new ClipEvent("mid", 0.5f));
        var animator = new Animator(new AnimatorBuilder().State("A", clip).Build());
        int start = 0, mid = 0;
        for (var i = 0; i < 40; i++) // 2.5 cycles
        {
            animator.Step(Dt);
            start += animator.CountMarkers("start");
            mid += animator.CountMarkers("mid");
        }
        Assert.Equal(3, start);
        Assert.Equal(3, mid);
    }

    [Fact]
    public void ALongStepDoesNotSkipMarkers()
    {
        var clip = TestClips.Constant("a", 0f, 1f, true, new ClipEvent("mid", 0.5f));
        var animator = new Animator(new AnimatorBuilder().State("A", clip).Build());
        animator.Step(3f);
        Assert.Equal(3, animator.CountMarkers("mid"));
    }

    [Fact]
    public void OneShotMarkersFireOnceAndAFadingStateIsSilent()
    {
        var swing = TestClips.Constant("swing", 0f, 1f, false, new ClipEvent("hit", 0.5f));
        Animator Swing()
        {
            var graph = new AnimatorBuilder().Trigger("Cancel").State("Swing", swing).State("Idle", TestClips.Constant("idle", 0f));
            graph.Transition("Swing", "Idle").WhenTriggered("Cancel").BlendOver(2f);
            return new Animator(graph.Build());
        }

        var finished = Swing();
        var cancelled = Swing();
        cancelled.Parameters.SetTrigger("Cancel");
        int hits = 0, hitsAfterCancel = 0;
        for (var i = 0; i < 64; i++)
        {
            finished.Step(Dt);
            cancelled.Step(Dt);
            hits += finished.CountMarkers("hit");
            hitsAfterCancel += cancelled.CountMarkers("hit");
        }
        Assert.Equal(1, hits);
        Assert.Equal(0, hitsAfterCancel);
    }

    [Fact]
    public void StateSpeedScalesPlayback()
    {
        var animator = new Animator(new AnimatorBuilder().State("A", TestClips.Constant("a", 0f, duration: 2f), speed: 4f).Build());
        animator.Step(0.25f);
        Assert.Equal(0.5, animator.NormalizedTime, 6);
    }

    [Fact]
    public void AnimatorsSharingADefinitionAreIndependent()
    {
        var graph = Abc();
        graph.Transition("A", "B").WhenTrue("ToB");
        graph.Transition("B", "C").WhenTrue("ToC");
        var definition = graph.Build();
        var first = new Animator(definition);
        var second = new Animator(definition);
        first.Parameters.SetBool("ToB", true);
        first.Step(Dt);
        second.Step(Dt);
        Assert.Equal("B", first.CurrentState.Name);
        Assert.Equal("A", second.CurrentState.Name);
    }

    [Fact]
    public void AlwaysTrueCyclesTakeOneTransitionPerStep()
    {
        var animator = Make(g =>
        {
            g.Transition("A", "B").WhenFalse("ToB");
            g.Transition("B", "C").WhenFalse("ToB");
            g.Transition("C", "A").WhenFalse("ToB");
        });
        animator.Step(Dt);
        Assert.Equal("B", animator.CurrentState.Name);
        animator.Step(Dt);
        Assert.Equal("C", animator.CurrentState.Name);
    }

    [Fact]
    public void InvalidTimeStepsThrow()
    {
        var animator = new Animator(new AnimatorBuilder().State("A", TestClips.Constant("a", 0f)).Build());
        Assert.Throws<ArgumentOutOfRangeException>(() => animator.Step(-0.1f));
        Assert.Throws<ArgumentOutOfRangeException>(() => animator.Step(float.NaN));
    }
}
