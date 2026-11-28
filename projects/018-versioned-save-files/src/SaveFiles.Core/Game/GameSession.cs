using SaveFiles.Core.Randomness;
using SaveFiles.Core.Schema;

namespace SaveFiles.Core.Game;

/// <summary>
/// A tiny headless RPG loop that exists to produce realistic save data: the hero wanders,
/// meets something every few seconds, and collects gold, items, xp and quest progress.
/// <para>
/// The split between saved and transient state is the point. <see cref="Snapshot"/>
/// captures progress (profile, wallet, position, inventory, playtime, quests). The walk
/// heading and the encounter timer are transient: they reset on load, the same way most
/// games restart enemy timers and ambient state from a checkpoint.
/// </para>
/// </summary>
public sealed class GameSession
{
    public const string SlimeQuest = "core:slime_hunt";
    public const int SlimeQuestFinalStage = 3;

    private static readonly LootEntry[] LootTable =
    [
        new("gold", 50, 10, 29),
        new("core:potion_minor", 25, 1, 1),
        new("core:arrow", 15, 5, 9),
        new("gems", 5, 1, 1),
        new("core:slime_jelly", 5, 1, 2),
    ];

    private static readonly int TotalWeight = LootTable.Sum(e => e.Weight);

    private readonly IRandom _rng;
    private readonly SessionTuning _tuning;
    private readonly List<ItemStack> _inventory = [];
    private readonly SortedDictionary<string, int> _quests = new(StringComparer.Ordinal);

    private string _name;
    private int _level = 1;
    private long _xp;
    private long _gold;
    private long _gems;
    private double _x;
    private double _y;
    private double _heading;
    private double _encounterTimer;

    public GameSession(string playerName, IRandom rng, SessionTuning? tuning = null)
    {
        if (string.IsNullOrWhiteSpace(playerName) || playerName.Length > SaveSerializer.MaxNameLength)
        {
            throw new ArgumentException($"Player name must be 1-{SaveSerializer.MaxNameLength} characters.", nameof(playerName));
        }
        _name = playerName;
        _rng = rng ?? throw new ArgumentNullException(nameof(rng));
        _tuning = (tuning ?? new SessionTuning()).Validated();
    }

    /// <summary>Continues a saved game. Transient state starts fresh.</summary>
    public static GameSession FromSave(SaveGame save, IRandom rng, SessionTuning? tuning = null)
    {
        ArgumentNullException.ThrowIfNull(save);
        var session = new GameSession(save.Profile.Name, rng, tuning)
        {
            _level = save.Profile.Level,
            _xp = save.Profile.Xp,
            _gold = save.Wallet.Gold,
            _gems = save.Wallet.Gems,
            _x = save.Position.X,
            _y = save.Position.Y,
            PlaytimeSeconds = save.PlaytimeSeconds,
        };
        session._inventory.AddRange(save.Inventory);
        foreach (var (id, stage) in save.Quests)
        {
            session._quests[id] = stage;
        }
        return session;
    }

    public double PlaytimeSeconds { get; private set; }

    public int Level => _level;

    public int Encounters { get; private set; }

    /// <summary>Advances the simulation by <paramref name="dt"/> seconds.</summary>
    public void Update(double dt)
    {
        if (!double.IsFinite(dt) || dt < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(dt), dt, "dt must be finite and >= 0.");
        }

        PlaytimeSeconds += dt;
        _heading += (_rng.NextDouble() * 2 - 1) * _tuning.TurnRate * dt;
        _x += Math.Cos(_heading) * _tuning.WalkSpeed * dt;
        _y += Math.Sin(_heading) * _tuning.WalkSpeed * dt;

        // An accumulator, not "if timer > interval": a long frame triggers every encounter
        // it covered, so the result doesn't depend on frame rate.
        _encounterTimer += dt;
        while (_encounterTimer >= _tuning.EncounterInterval)
        {
            _encounterTimer -= _tuning.EncounterInterval;
            Encounter();
        }
    }

    /// <summary>The persistent part of the state, at the current schema version.</summary>
    public SaveGame Snapshot() => new(
        new PlayerProfile(_name, _level, _xp),
        new Wallet(_gold, _gems),
        new Position(_x, _y),
        _inventory.ToArray(),
        PlaytimeSeconds,
        new SortedDictionary<string, int>(_quests, StringComparer.Ordinal));

    /// <summary>Total xp needed to reach <paramref name="level"/> + 1: 100, 300, 600, ...</summary>
    public static long XpForNextLevel(int level) => 50L * level * (level + 1);

    private void Encounter()
    {
        Encounters++;
        var loot = RollLoot();
        var amount = loot.Min + _rng.NextInt(loot.Max - loot.Min + 1);
        switch (loot.Id)
        {
            case "gold":
                _gold += amount;
                break;
            case "gems":
                _gems += amount;
                break;
            default:
                AddItem(loot.Id, amount);
                break;
        }

        GainXp(_tuning.XpPerEncounter);

        var stage = _quests.GetValueOrDefault(SlimeQuest);
        if (stage < SlimeQuestFinalStage && _rng.NextDouble() < _tuning.QuestAdvanceChance)
        {
            _quests[SlimeQuest] = stage + 1;
        }
    }

    private LootEntry RollLoot()
    {
        var roll = _rng.NextInt(TotalWeight);
        foreach (var entry in LootTable)
        {
            if (roll < entry.Weight)
            {
                return entry;
            }
            roll -= entry.Weight;
        }
        throw new InvalidOperationException("Loot roll fell outside the table.");
    }

    private void AddItem(string id, int count)
    {
        var index = _inventory.FindIndex(s => s.Id == id);
        if (index < 0)
        {
            _inventory.Add(new ItemStack(id, Math.Min(count, SaveSerializer.MaxStack)));
        }
        else
        {
            // Stacks cap at the schema limit; overflow is dropped, as a full stack would be in game.
            _inventory[index] = _inventory[index] with { Count = Math.Min(_inventory[index].Count + count, SaveSerializer.MaxStack) };
        }
    }

    private void GainXp(int amount)
    {
        _xp += amount;
        while (_level < SaveSerializer.MaxLevel && _xp >= XpForNextLevel(_level))
        {
            _level++;
        }
    }

    private sealed record LootEntry(string Id, int Weight, int Min, int Max);
}
