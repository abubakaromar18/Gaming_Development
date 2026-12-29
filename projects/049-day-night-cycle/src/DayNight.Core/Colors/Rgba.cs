namespace DayNight.Core.Colors;

/// <summary>An 8-bit sRGB color with straight (non-premultiplied) alpha: what a canvas draws.</summary>
public readonly record struct Rgba(byte R, byte G, byte B, byte A = 255);
