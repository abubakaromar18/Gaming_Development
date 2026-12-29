using DayNight.Core.Colors;
using DayNight.Core.Rendering;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;

namespace DayNight.Desktop;

/// <summary>
/// <see cref="ICanvas"/> on a SpriteBatch. Rectangles are a stretched 1×1 pixel, circles a
/// stretched anti-aliased disc, and glows a radial falloff texture drawn with additive
/// blending. Blend mode changes end the current batch and start a new one; the composer
/// draws in an order that keeps those switches to a few per frame.
/// </summary>
public sealed class SpriteBatchCanvas : ICanvas, IDisposable
{
    private const int TextureSize = 128;

    private readonly SpriteBatch _batch;
    private readonly Texture2D _pixel;
    private readonly Texture2D _disc;
    private readonly Texture2D _glow;
    private BlendState? _active;

    public SpriteBatchCanvas(GraphicsDevice device)
    {
        ArgumentNullException.ThrowIfNull(device);
        _batch = new SpriteBatch(device);
        _pixel = new Texture2D(device, 1, 1);
        _pixel.SetData(new[] { Color.White });
        _disc = Radial(device, d => Math.Clamp((1f - d) * TextureSize / 2f, 0f, 1f));
        _glow = Radial(device, d => d >= 1f ? 0f : (1f - d) * (1f - d));
    }

    public void Begin() => Use(BlendState.NonPremultiplied);

    public void End()
    {
        if (_active is not null)
        {
            _batch.End();
            _active = null;
        }
    }

    public void FillRect(float x, float y, float width, float height, Rgba color)
    {
        Use(BlendState.NonPremultiplied);
        _batch.Draw(_pixel, new Vector2(x, y), null, ToColor(color), 0f, Vector2.Zero, new Vector2(width, height), SpriteEffects.None, 0f);
    }

    public void FillCircle(float centerX, float centerY, float radius, Rgba color)
    {
        Use(BlendState.NonPremultiplied);
        Stamp(_disc, centerX, centerY, radius, ToColor(color));
    }

    public void Glow(float centerX, float centerY, float radius, Rgba color)
    {
        // Additive: destination += source × alpha, so the glow texture's falloff scales the light.
        Use(BlendState.Additive);
        var strength = color.A / 255f;
        Stamp(_glow, centerX, centerY, radius, new Color(color.R / 255f * strength, color.G / 255f * strength, color.B / 255f * strength, 1f));
    }

    public void Dispose()
    {
        _batch.Dispose();
        _pixel.Dispose();
        _disc.Dispose();
        _glow.Dispose();
    }

    private void Stamp(Texture2D texture, float cx, float cy, float radius, Color color)
    {
        var scale = radius * 2f / TextureSize;
        _batch.Draw(texture, new Vector2(cx, cy), null, color, 0f, new Vector2(TextureSize / 2f), scale, SpriteEffects.None, 0f);
    }

    private void Use(BlendState blend)
    {
        if (ReferenceEquals(_active, blend))
        {
            return;
        }
        End();
        _batch.Begin(SpriteSortMode.Deferred, blend, SamplerState.LinearClamp);
        _active = blend;
    }

    private static Color ToColor(Rgba c) => new(c.R, c.G, c.B, c.A);

    /// <summary>Builds a white texture whose alpha is <paramref name="alphaAt"/> of the normalized distance from the centre.</summary>
    private static Texture2D Radial(GraphicsDevice device, Func<float, float> alphaAt)
    {
        var data = new Color[TextureSize * TextureSize];
        var half = TextureSize / 2f;
        for (var y = 0; y < TextureSize; y++)
        {
            for (var x = 0; x < TextureSize; x++)
            {
                var dx = (x + 0.5f - half) / half;
                var dy = (y + 0.5f - half) / half;
                var a = alphaAt(MathF.Sqrt(dx * dx + dy * dy));
                data[y * TextureSize + x] = new Color(1f, 1f, 1f, a);
            }
        }
        var texture = new Texture2D(device, TextureSize, TextureSize);
        texture.SetData(data);
        return texture;
    }
}
