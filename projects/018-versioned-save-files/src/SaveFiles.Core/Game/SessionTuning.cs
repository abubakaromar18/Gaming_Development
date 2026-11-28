namespace SaveFiles.Core.Game;

/// <summary>Knobs for the demo simulation. Immutable; use <c>with</c> to vary.</summary>
public sealed record SessionTuning
{
    /// <summary>World units per second.</summary>
    public double WalkSpeed { get; init; } = 2.0;

    /// <summary>Maximum heading change, radians per second, of the random walk.</summary>
    public double TurnRate { get; init; } = 1.5;

    /// <summary>Seconds of play between loot encounters.</summary>
    public double EncounterInterval { get; init; } = 4.0;

    public int XpPerEncounter { get; init; } = 25;

    /// <summary>Chance per encounter that the slime quest advances a stage.</summary>
    public double QuestAdvanceChance { get; init; } = 0.2;

    public SessionTuning Validated()
    {
        if (!(WalkSpeed >= 0) || !double.IsFinite(WalkSpeed)) throw new ArgumentException("WalkSpeed must be finite and >= 0.", nameof(WalkSpeed));
        if (!(TurnRate >= 0) || !double.IsFinite(TurnRate)) throw new ArgumentException("TurnRate must be finite and >= 0.", nameof(TurnRate));
        if (!(EncounterInterval > 0) || !double.IsFinite(EncounterInterval)) throw new ArgumentException("EncounterInterval must be finite and > 0.", nameof(EncounterInterval));
        if (XpPerEncounter < 0) throw new ArgumentException("XpPerEncounter must be >= 0.", nameof(XpPerEncounter));
        if (QuestAdvanceChance is < 0 or > 1) throw new ArgumentException("QuestAdvanceChance must be in [0, 1].", nameof(QuestAdvanceChance));
        return this;
    }
}
