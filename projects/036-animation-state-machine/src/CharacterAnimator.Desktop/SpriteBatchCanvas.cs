using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.Rendering;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;

namespace CharacterAnimator.Desktop;

/// <summary>
/// <see cref="ICanvas"/> on a SpriteBatch. Rectangles and lines are both the same 1×1 white
/// texture, stretched, rotated and tinted. Use it between SpriteBatch.Begin and End.
/// </summary>
public sealed class SpriteBatchCanvas : ICanvas
{
    private readonly SpriteBatch _batch;
    private readonly Texture2D _pixel;

    public SpriteBatchCanvas(SpriteBatch batch, Texture2D pixel)
    {
        _batch = batch ?? throw new ArgumentNullException(nameof(batch));
        _pixel = pixel ?? throw new ArgumentNullException(nameof(pixel));
    }

    public void FillRect(float x, float y, float width, float height, Rgba color) =>
        Stretch(new Vector2(x, y), 0f, Vector2.Zero, new Vector2(width, height), color);

    public void DrawLine(Vec2 from, Vec2 to, float thickness, Rgba color)
    {
        // Origin (0, 0.5) puts the texture's left edge centre on the start point, so it
        // rotates around the line's axis instead of around a corner.
        var along = to - from;
        Stretch(new Vector2(from.X, from.Y), MathF.Atan2(along.Y, along.X), new Vector2(0f, 0.5f), new Vector2(along.Length, thickness), color);
    }

    private void Stretch(Vector2 position, float rotation, Vector2 origin, Vector2 size, Rgba color) =>
        _batch.Draw(_pixel, position, null, new Color(color.R, color.G, color.B, color.A), rotation, origin, size, SpriteEffects.None, 0f);
}
