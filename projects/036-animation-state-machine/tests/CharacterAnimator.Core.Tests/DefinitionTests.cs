using CharacterAnimator.Core.StateMachine;

namespace CharacterAnimator.Core.Tests;

public class DefinitionTests
{
    private static AnimatorBuilder TwoStates() => new AnimatorBuilder()
        .Float("Speed").Bool("Flag").Trigger("Go")
        .State("A", TestClips.Constant("a", 0f))
        .State("B", TestClips.Constant("b", 10f));

    private static string ErrorsOf(AnimatorBuilder graph) =>
        string.Join("\n", Assert.Throws<AnimatorDefinitionException>(() => graph.Build()).Errors);

    [Fact]
    public void FirstStateIsTheDefault()
    {
        var graph = TwoStates();
        graph.Transition("A", "B").WhenTrue("Flag");
        Assert.Equal("A", new Animator(graph.Build()).CurrentState.Name);
    }

    [Fact]
    public void AllProblemsAreReportedTogether()
    {
        var graph = TwoStates().State("A", TestClips.Constant("again", 0f));
        graph.Transition("A", "Nowhere").WhenTrue("Flag");
        graph.Transition("Lost", "B").WhenTrue("Flag");
        graph.Transition("A", "B").WhenTrue("Missing").BlendOver(-1f);

        var errors = ErrorsOf(graph);
        Assert.Contains("state 'A' is declared twice", errors);
        Assert.Contains("A -> Nowhere leads to an unknown state", errors);
        Assert.Contains("Lost -> B starts at an unknown state", errors);
        Assert.Contains("unknown parameter 'Missing'", errors);
        Assert.Contains("invalid blend time", errors);
    }

    [Fact]
    public void ConditionsMustMatchTheParameterType()
    {
        var graph = TwoStates();
        graph.Transition("A", "B").WhenTrue("Speed");
        graph.Transition("A", "B").WhenGreater("Go", 1f);
        var errors = ErrorsOf(graph);
        Assert.Contains("tests 'Speed' as a Bool, but it is a Float", errors);
        Assert.Contains("tests 'Go' as a Float, but it is a Trigger", errors);
    }

    [Fact]
    public void UnconditionalTransitionsNeedAnExitTime()
    {
        var graph = TwoStates();
        graph.Transition("A", "B");
        Assert.Contains("no condition and no exit time", ErrorsOf(graph));
    }

    [Fact]
    public void UnreachableStatesAreReported()
    {
        var graph = TwoStates();
        graph.Transition("B", "A").WhenTrue("Flag");
        Assert.Contains("'B' can never be reached", ErrorsOf(graph));
    }

    [Fact]
    public void AnyStateTargetsCountAsReachable()
    {
        var graph = TwoStates();
        graph.AnyStateTransition("B").WhenTriggered("Go");
        Assert.Equal(2, graph.Build().States.Count);
    }

    [Fact]
    public void SelfTransitionsNeedATrigger()
    {
        var graph = TwoStates();
        graph.AnyStateTransition("B").WhenTrue("Flag").AllowSelf();
        Assert.Contains("allows self-transitions", ErrorsOf(graph));
    }

    [Fact]
    public void BlendTreeParameterMustBeAFloat()
    {
        var tree = new Clips.BlendTree1D("Flag", (0f, TestClips.Constant("a", 0f)), (1f, TestClips.Constant("b", 0f)));
        Assert.Contains("not a float parameter", ErrorsOf(new AnimatorBuilder().Bool("Flag").State("A", tree)));
    }

    [Fact]
    public void AnEmptyGraphIsRejected() => Assert.Contains("no states", ErrorsOf(new AnimatorBuilder()));

    [Fact]
    public void WrongParameterNamesAndTypesThrowAtRuntime()
    {
        var graph = TwoStates();
        graph.Transition("A", "B").WhenTrue("Flag");
        var parameters = new Animator(graph.Build()).Parameters;
        Assert.Throws<KeyNotFoundException>(() => parameters.SetBool("flag", true));
        Assert.Throws<InvalidOperationException>(() => parameters.SetBool("Speed", true));
        Assert.Throws<ArgumentOutOfRangeException>(() => parameters.SetFloat("Speed", float.NaN));
    }
}
