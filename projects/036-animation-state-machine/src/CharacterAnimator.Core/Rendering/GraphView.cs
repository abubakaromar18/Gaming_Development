using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.StateMachine;
using States = CharacterAnimator.Core.Character.FighterGraph.States;

namespace CharacterAnimator.Core.Rendering;

/// <summary>
/// A live picture of the state graph, like the one in an engine's editor: the current state
/// fills up as it blends in, the fading one drains, and a dot travels along the active edge.
/// </summary>
public static class GraphView
{
    private const float NodeWidth = 104f;
    private const float NodeHeight = 26f;

    private static readonly Rgba Edge = new(62, 70, 92);
    private static readonly Rgba Node = new(40, 46, 64);
    private static readonly Rgba Incoming = new(70, 170, 110);
    private static readonly Rgba Outgoing = new(190, 120, 50);
    private static readonly Rgba Text = new(225, 230, 240);

    /// <summary>Hand-placed node centres relative to the view's origin.</summary>
    private static readonly Dictionary<string, Vec2> Layout = new()
    {
        [States.Fidget] = new(70f, 20f),
        [States.Crouch] = new(70f, 170f),
        [States.Locomotion] = new(210f, 95f),
        [States.Rise] = new(350f, 20f),
        [States.Fall] = new(490f, 20f),
        [States.Land] = new(420f, 95f),
        [States.Slash] = new(350f, 170f),
        [States.Uppercut] = new(490f, 170f),
        [States.Hurt] = new(140f, 230f),
        [States.Death] = new(280f, 230f),
    };

    public static void Draw(ICanvas canvas, Animator animator, Vec2 origin)
    {
        ArgumentNullException.ThrowIfNull(canvas);
        ArgumentNullException.ThrowIfNull(animator);

        var states = animator.Definition.States;
        foreach (var state in states)
        {
            foreach (var transition in state.Transitions)
            {
                canvas.DrawLine(Center(state, origin), Center(states[transition.Target], origin), 1f, Edge);
            }
        }
        if (animator.FadingState is { } fading)
        {
            var from = Center(fading, origin);
            var to = Center(animator.CurrentState, origin);
            canvas.DrawLine(from, to, 3f, Incoming);
            var dot = from + (to - from) * animator.BlendWeight;
            DrawNodes(canvas, animator, origin);
            canvas.FillRect(dot.X - 5f, dot.Y - 5f, 10f, 10f, Text);
        }
        else
        {
            DrawNodes(canvas, animator, origin);
        }
        PixelFont.Draw(canvas, "HURT AND DEATH: FROM ANY STATE", origin.X + 345f, origin.Y + 227f, 1.5f, Text.WithAlpha(0.5f));
    }

    private static void DrawNodes(ICanvas canvas, Animator animator, Vec2 origin)
    {
        foreach (var state in animator.Definition.States)
        {
            var center = Center(state, origin);
            var x = center.X - NodeWidth / 2f;
            var y = center.Y - NodeHeight / 2f;
            canvas.FillRect(x, y, NodeWidth, NodeHeight, Node);
            if (state == animator.CurrentState)
            {
                canvas.FillRect(x, y, NodeWidth * animator.BlendWeight, NodeHeight, Incoming);
            }
            else if (state == animator.FadingState)
            {
                canvas.FillRect(x, y, NodeWidth * (1f - animator.BlendWeight), NodeHeight, Outgoing);
            }
            PixelFont.DrawCentered(canvas, state.Name, center.X, center.Y - 5f, 2f, Text);
        }
    }

    private static Vec2 Center(StateDefinition state, Vec2 origin) => origin + Layout[state.Name];
}
