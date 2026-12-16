using System.Globalization;
using CharacterAnimator.Core.Character;
using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.Simulation;
using CharacterAnimator.Core.StateMachine;

namespace CharacterAnimator.Core.Rendering;

/// <summary>Draws the whole demo on a <see cref="Width"/>×<see cref="Height"/> canvas. Only reads state.</summary>
public static class SceneRenderer
{
    public const int Width = (int)Stage.Width;
    public const int Height = 540;

    private const float PanelX = 620f;
    private const float LineHeight = 16f;

    private static readonly Rgba Sky = new(20, 24, 36);
    private static readonly Rgba Ground = new(48, 56, 74);
    private static readonly Rgba GroundTop = new(92, 106, 134);
    private static readonly Rgba Text = new(225, 230, 240);
    private static readonly Rgba Muted = new(130, 140, 165);
    private static readonly Rgba On = new(110, 210, 140);
    private static readonly Rgba Warning = new(230, 150, 70);
    private static readonly Rgba Straw = new(200, 165, 95);

    public static void Draw(ICanvas canvas, DemoSession session)
    {
        ArgumentNullException.ThrowIfNull(canvas);
        ArgumentNullException.ThrowIfNull(session);

        canvas.FillRect(0f, 0f, Width, Height, Sky);
        DrawStage(canvas);
        DrawDummy(canvas, session.Dummy);
        DrawDust(canvas, session.Dust);

        var fighter = session.Fighter;
        FigureRenderer.Draw(canvas, Figure.Solve(fighter.Animator.Pose, fighter.Feet, fighter.Facing));

        GraphView.Draw(canvas, fighter.Animator, new Vec2(16f, 20f));
        DrawParameters(canvas, fighter.Animator);
        DrawPlayback(canvas, session);
        DrawLog(canvas, session.Log);
        PixelFont.Draw(canvas, "ARROWS MOVE/CROUCH  SHIFT RUN  SPACE JUMP  J ATTACK  H HURT  K KILL/REVIVE  B BLENDING  T SLOW MOTION",
            16f, Height - 18f, 2f, Muted);
    }

    private static void DrawStage(ICanvas canvas)
    {
        canvas.FillRect(0f, Stage.FloorY, Width, Height - Stage.FloorY, Ground);
        canvas.FillRect(0f, Stage.FloorY, Width, 3f, GroundTop);
        const float ledgeWidth = Stage.LedgeRight - Stage.LedgeLeft;
        canvas.FillRect(Stage.LedgeLeft, Stage.LedgeY, ledgeWidth, 14f, Ground);
        canvas.FillRect(Stage.LedgeLeft, Stage.LedgeY, ledgeWidth, 3f, GroundTop);
    }

    private static void DrawDummy(ICanvas canvas, Dummy dummy)
    {
        var (sin, cos) = MathF.SinCos(dummy.Sway * MathF.PI / 180f);
        var up = new Vec2(sin, -cos);
        var side = new Vec2(cos, sin);
        var foot = new Vec2(dummy.X, Stage.FloorY);
        canvas.DrawLine(foot, foot + up * 50f, 6f, new Rgba(110, 84, 56));
        canvas.DrawLine(foot + up * 42f, foot + up * 86f, 24f, Straw);
        canvas.DrawLine(foot + up * 74f - side * 26f, foot + up * 74f + side * 26f, 7f, new Rgba(110, 84, 56));
        canvas.DrawLine(foot + up * 90f, foot + up * 110f, 18f, Straw);
        PixelFont.DrawCentered(canvas, "HITS " + dummy.Hits.ToString(CultureInfo.InvariantCulture), dummy.X, Stage.FloorY + 5f, 2f, Text);
    }

    private static void DrawDust(ICanvas canvas, DustPool dust)
    {
        foreach (var speck in dust.Specks)
        {
            if (speck.Life > 0f)
            {
                canvas.FillRect(speck.Position.X - 2f, speck.Position.Y - 3f, 4f, 4f, Muted.WithAlpha(speck.Life / DustPool.LifeSeconds));
            }
        }
    }

    private static void DrawParameters(ICanvas canvas, Animator animator)
    {
        PixelFont.Draw(canvas, "PARAMETERS", PanelX, 16f, 2f, Muted);
        var y = 34f;
        foreach (var parameter in animator.Definition.Parameters)
        {
            var (value, active) = Describe(animator.Parameters, parameter);
            PixelFont.Draw(canvas, parameter.Name, PanelX, y, 2f, Text);
            PixelFont.Draw(canvas, value, PanelX + 96f, y, 2f, active ? On : Muted);
            y += LineHeight;
        }
    }

    private static (string Value, bool Active) Describe(ParameterSet parameters, ParameterDefinition parameter)
    {
        switch (parameter.Type)
        {
            case ParameterType.Float:
                var value = parameters.GetFloat(parameter.Name);
                return (value.ToString("0", CultureInfo.InvariantCulture), value != 0f);
            case ParameterType.Bool:
                var set = parameters.GetBool(parameter.Name);
                return (set ? "TRUE" : "FALSE", set);
            default:
                var armed = parameters.IsTriggered(parameter.Name);
                return (armed ? "ARMED" : "-", armed);
        }
    }

    private static void DrawPlayback(ICanvas canvas, DemoSession session)
    {
        var animator = session.Fighter.Animator;
        var y = 34f + animator.Definition.Parameters.Count * LineHeight + 10f;

        PixelFont.Draw(canvas, "TIME", PanelX, y, 2f, Muted);
        var time = animator.NormalizedTime;
        var phase = animator.CurrentState.Motion.Loops ? time - Math.Floor(time) : Math.Min(time, 1.0);
        DrawBar(canvas, y, (float)phase, Text);

        y += LineHeight;
        PixelFont.Draw(canvas, "BLEND", PanelX, y, 2f, Muted);
        DrawBar(canvas, y, animator.BlendWeight, On);

        y += LineHeight;
        var source = !animator.IsBlending ? "SETTLED" : animator.FadingState is { } fading ? "FROM " + fading.Name : "FROM FROZEN POSE";
        PixelFont.Draw(canvas, source, PanelX, y, 2f, animator.IsBlending && animator.FadingState is null ? Warning : Muted);

        y += LineHeight;
        if (!animator.BlendingEnabled)
        {
            PixelFont.Draw(canvas, "BLENDING OFF", PanelX, y, 2f, Warning);
        }
        if (session.SlowMotion)
        {
            PixelFont.Draw(canvas, "SLOW MOTION", PanelX + 110f, y, 2f, Warning);
        }
    }

    private static void DrawBar(ICanvas canvas, float y, float fill, Rgba color)
    {
        canvas.FillRect(PanelX + 56f, y + 1f, 110f, 8f, Ground);
        canvas.FillRect(PanelX + 56f, y + 1f, 110f * fill, 8f, color);
    }

    private static void DrawLog(ICanvas canvas, IReadOnlyList<string> log)
    {
        PixelFont.Draw(canvas, "EVENTS", 820f, 16f, 2f, Muted);
        for (var i = 0; i < log.Count; i++)
        {
            var age = log.Count - 1 - i;
            PixelFont.Draw(canvas, log[i], 820f, 34f + i * LineHeight, 2f, Text.WithAlpha(1f - age * 0.09f));
        }
    }
}
