#pragma once

#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace dbg {

// A console variable ("cvar") is a named, typed, runtime-tweakable setting.
// Engines from Quake to Unreal expose hundreds of them so designers and
// programmers can change behavior without recompiling.

enum class CVarType { Bool, Int, Float, String };

using CVarValue = std::variant<bool, int, float, std::string>;

namespace CVarFlag {
inline constexpr std::uint32_t None = 0;
inline constexpr std::uint32_t ReadOnly = 1u << 0; // only code can change it
inline constexpr std::uint32_t Cheat = 1u << 1;    // console needs cheats enabled
inline constexpr std::uint32_t Archive = 1u << 2;  // persisted to the config file
} // namespace CVarFlag

struct CVarSpec {
    std::string name;
    std::string description;
    CVarValue defaultValue;
    std::optional<double> min; // numeric types only
    std::optional<double> max;
    std::uint32_t flags = CVarFlag::None;
};

class CVar {
public:
    const std::string& name() const { return name_; }
    const std::string& description() const { return description_; }
    std::uint32_t flags() const { return flags_; }
    bool hasFlag(std::uint32_t flag) const { return (flags_ & flag) != 0; }
    CVarType type() const { return static_cast<CVarType>(value_.index()); }

    const CVarValue& value() const { return value_; }
    const CVarValue& defaultValue() const { return default_; }
    bool isModified() const { return value_ != default_; }
    const std::optional<double>& min() const { return min_; }
    const std::optional<double>& max() const { return max_; }

    // Typed reads. Asking for the wrong type is a programming error and throws
    // std::bad_variant_access, which tests catch immediately.
    bool asBool() const { return std::get<bool>(value_); }
    int asInt() const { return std::get<int>(value_); }
    float asFloat() const { return std::get<float>(value_); }
    const std::string& asString() const { return std::get<std::string>(value_); }

    // Canonical text form, e.g. "1", "0.25", "hello world".
    std::string toString() const;
    std::string defaultToString() const;

private:
    friend class CVarRegistry;
    CVar() = default;

    std::string name_;
    std::string description_;
    CVarValue value_;
    CVarValue default_;
    std::optional<double> min_;
    std::optional<double> max_;
    std::uint32_t flags_ = CVarFlag::None;
    std::vector<std::function<void(const CVar&)>> listeners_;
};

enum class SetStatus {
    Ok,
    Clamped,        // accepted, but pulled into [min, max]
    Unchanged,      // parsed fine and equals the current value
    Unknown,        // no cvar with that name
    ReadOnly,
    CheatProtected, // Cheat flag while cheats are disabled
    ParseError,
};

struct SetResult {
    SetStatus status;
    std::string message; // human-readable, ready to print in the console

    bool accepted() const {
        return status == SetStatus::Ok || status == SetStatus::Clamped ||
               status == SetStatus::Unchanged;
    }
};

// Who is asking for the change: code bypasses ReadOnly and Cheat protection,
// the console (a player or designer typing) does not.
enum class SetSource { Code, Console };

class CVarRegistry {
public:
    // Registers a cvar. Names are case-insensitive and stored lower-case; they
    // must match [a-z0-9_.]+ and be unique. Throws std::invalid_argument on a
    // bad name, duplicate, or min/max on a non-numeric type.
    CVar& add(CVarSpec spec);

    CVar* find(std::string_view name);
    const CVar* find(std::string_view name) const;
    bool contains(std::string_view name) const { return find(name) != nullptr; }

    // Parses `text` according to the cvar's type, validates, clamps, and
    // notifies listeners if the value actually changed.
    SetResult set(std::string_view name, std::string_view text, SetSource source = SetSource::Console);
    SetResult reset(std::string_view name, SetSource source = SetSource::Console);
    void resetAll();

    // Listeners run after every accepted change. Registration is for the
    // lifetime of the registry, which matches how engines use them (startup).
    void onChange(std::string_view name, std::function<void(const CVar&)> listener);

    // When cheats are turned off, every Cheat cvar snaps back to its default,
    // as in Source-engine games when sv_cheats goes to 0.
    void setCheatsEnabled(bool enabled);
    bool cheatsEnabled() const { return cheatsEnabled_; }

    // Sorted names that start with `prefix` (case-insensitive).
    std::vector<std::string> namesWithPrefix(std::string_view prefix) const;
    std::size_t size() const { return vars_.size(); }

    // `set name value` lines for every Archive cvar that differs from its
    // default. Feeding the text back through the console restores them.
    std::string serializeArchived() const;

private:
    SetResult assign(CVar& var, CVarValue value, bool clamped);
    void notify(const CVar& var);

    // std::map gives sorted iteration (for listings and completion) and
    // stable node addresses, so CVar& handles stay valid as vars are added.
    std::map<std::string, std::unique_ptr<CVar>, std::less<>> vars_;
    bool cheatsEnabled_ = false;
};

std::string toLower(std::string_view text);
std::string_view typeName(CVarType type);

} // namespace dbg
