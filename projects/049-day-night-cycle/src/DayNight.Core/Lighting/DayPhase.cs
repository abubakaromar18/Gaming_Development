namespace DayNight.Core.Lighting;

/// <summary>Coarse time-of-day bucket for gameplay: shop hours, spawn tables, NPC schedules.</summary>
public enum DayPhase
{
    Night,
    Dawn,
    Day,
    Dusk,
}

/// <summary>Raised when the world crosses from one phase into the next.</summary>
public readonly record struct PhaseChange(DayPhase From, DayPhase To, int Day, double Hour);
