using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Rendering;

/// <summary>Draws a solved <see cref="Figure"/> as thick limbs, back to front.</summary>
public static class FigureRenderer
{
    private static readonly Rgba Skin = new(240, 200, 160);
    private static readonly Rgba Tunic = new(70, 130, 200);
    private static readonly Rgba Trousers = new(60, 70, 110);
    private static readonly Rgba Steel = new(215, 225, 235);

    /// <summary>How much the far limbs are darkened so they read as behind the body.</summary>
    private const float BackShade = 0.45f;

    public static void Draw(ICanvas canvas, in Figure f)
    {
        ArgumentNullException.ThrowIfNull(canvas);
        Limb(canvas, f.Neck, f.BackElbow, f.BackHand, 8f, Shade(Tunic), Shade(Skin));
        Limb(canvas, f.Hips, f.BackKnee, f.BackFoot, 10f, Shade(Trousers), Shade(Trousers));
        Limb(canvas, f.Hips, f.FrontKnee, f.FrontFoot, 10f, Trousers, Trousers);
        Segment(canvas, f.Hips, f.Neck, 17f, Tunic);
        Segment(canvas, f.Neck, f.HeadTop, 17f, Skin);
        canvas.DrawLine(f.FrontHand, f.BladeTip, 4f, Steel);
        Limb(canvas, f.Neck, f.FrontElbow, f.FrontHand, 8f, Rgba.Lerp(Tunic, Steel, 0.2f), Skin);
    }

    private static Rgba Shade(Rgba color) => Rgba.Lerp(color, new Rgba(20, 24, 36), BackShade);

    private static void Limb(ICanvas canvas, Vec2 root, Vec2 joint, Vec2 end, float thickness, Rgba upper, Rgba lower)
    {
        Segment(canvas, joint, end, thickness, lower);
        Segment(canvas, root, joint, thickness, upper);
    }

    /// <summary>A line lengthened by a third of its width at both ends, which closes the gap at a bent joint.</summary>
    private static void Segment(ICanvas canvas, Vec2 from, Vec2 to, float thickness, Rgba color)
    {
        var along = to - from;
        var cap = along * (thickness / 3f / along.Length);
        canvas.DrawLine(from - cap, to + cap, thickness, color);
    }
}
