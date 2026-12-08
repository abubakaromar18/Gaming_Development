#include "core/CVar.hpp"

#include "core/Tokenizer.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <format>
#include <stdexcept>
#include <type_traits>

namespace dbg {

std::string toLower(std::string_view text) {
    std::string out(text);
    std::transform(out.begin(), out.end(), out.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return out;
}

std::string_view typeName(CVarType type) {
    switch (type) {
    case CVarType::Bool: return "bool";
    case CVarType::Int: return "int";
    case CVarType::Float: return "float";
    case CVarType::String: return "string";
    }
    return "?";
}

namespace {

std::string valueToString(const CVarValue& value) {
    return std::visit(
        [](const auto& v) -> std::string {
            using T = std::decay_t<decltype(v)>;
            if constexpr (std::is_same_v<T, bool>) {
                return v ? "1" : "0";
            } else if constexpr (std::is_same_v<T, std::string>) {
                return v;
            } else {
                // Shortest representation that round-trips: 0.25 not 0.250000.
                return std::format("{}", v);
            }
        },
        value);
}

bool validName(std::string_view name) {
    return !name.empty() && std::all_of(name.begin(), name.end(), [](char c) {
        return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '.';
    });
}

std::optional<bool> parseBool(std::string_view text) {
    const std::string t = toLower(text);
    if (t == "1" || t == "true" || t == "on" || t == "yes") return true;
    if (t == "0" || t == "false" || t == "off" || t == "no") return false;
    return std::nullopt;
}

template <typename T>
std::optional<T> parseNumber(std::string_view text) {
    if (!text.empty() && text.front() == '+') {
        text.remove_prefix(1); // from_chars rejects a leading '+'
    }
    T value{};
    const auto [ptr, ec] = std::from_chars(text.data(), text.data() + text.size(), value);
    if (ec != std::errc{} || ptr != text.data() + text.size()) {
        return std::nullopt;
    }
    if constexpr (std::is_floating_point_v<T>) {
        if (!std::isfinite(value)) return std::nullopt;
    }
    return value;
}

// Bounds are optional and independent, so they are applied one at a time
// (std::clamp would need both and requires lo <= hi).
double clampToRange(double v, const std::optional<double>& lo, const std::optional<double>& hi) {
    if (lo && v < *lo) return *lo;
    if (hi && v > *hi) return *hi;
    return v;
}

} // namespace

std::string CVar::toString() const { return valueToString(value_); }
std::string CVar::defaultToString() const { return valueToString(default_); }

CVar& CVarRegistry::add(CVarSpec spec) {
    std::string key = toLower(spec.name);
    if (!validName(key)) {
        throw std::invalid_argument(std::format("invalid cvar name '{}'", spec.name));
    }
    if (vars_.contains(key)) {
        throw std::invalid_argument(std::format("cvar '{}' already registered", key));
    }
    const bool numeric = std::holds_alternative<int>(spec.defaultValue) ||
                         std::holds_alternative<float>(spec.defaultValue);
    if (!numeric && (spec.min || spec.max)) {
        throw std::invalid_argument(std::format("cvar '{}': min/max need a numeric type", key));
    }
    if (spec.min && spec.max && *spec.min > *spec.max) {
        throw std::invalid_argument(std::format("cvar '{}': min > max", key));
    }

    auto var = std::unique_ptr<CVar>(new CVar());
    var->name_ = key;
    var->description_ = std::move(spec.description);
    var->value_ = spec.defaultValue;
    var->default_ = std::move(spec.defaultValue);
    var->min_ = spec.min;
    var->max_ = spec.max;
    var->flags_ = spec.flags;

    CVar& ref = *var;
    vars_.emplace(std::move(key), std::move(var));
    return ref;
}

CVar* CVarRegistry::find(std::string_view name) {
    const auto it = vars_.find(toLower(name));
    return it == vars_.end() ? nullptr : it->second.get();
}

const CVar* CVarRegistry::find(std::string_view name) const {
    const auto it = vars_.find(toLower(name));
    return it == vars_.end() ? nullptr : it->second.get();
}

SetResult CVarRegistry::set(std::string_view name, std::string_view text, SetSource source) {
    CVar* var = find(name);
    if (var == nullptr) {
        return {SetStatus::Unknown, std::format("unknown cvar '{}'", name)};
    }
    if (source == SetSource::Console) {
        if (var->hasFlag(CVarFlag::ReadOnly)) {
            return {SetStatus::ReadOnly, std::format("{} is read-only", var->name())};
        }
        if (var->hasFlag(CVarFlag::Cheat) && !cheatsEnabled_) {
            return {SetStatus::CheatProtected,
                    std::format("{} is cheat-protected; set sv_cheats 1 first", var->name())};
        }
    }

    auto parseError = [&] {
        return SetResult{SetStatus::ParseError,
                         std::format("{} expects a {}, got '{}'", var->name(),
                                     typeName(var->type()), text)};
    };

    switch (var->type()) {
    case CVarType::Bool: {
        const auto b = parseBool(text);
        if (!b) return parseError();
        return assign(*var, *b, false);
    }
    case CVarType::Int: {
        const auto n = parseNumber<int>(text);
        if (!n) return parseError();
        const double v = *n;
        const double clampedV = clampToRange(v, var->min(), var->max());
        return assign(*var, static_cast<int>(clampedV), clampedV != v);
    }
    case CVarType::Float: {
        const auto f = parseNumber<float>(text);
        if (!f) return parseError();
        const double v = *f;
        const double clampedV = clampToRange(v, var->min(), var->max());
        return assign(*var, static_cast<float>(clampedV), clampedV != v);
    }
    case CVarType::String:
        return assign(*var, std::string(text), false);
    }
    return parseError();
}

SetResult CVarRegistry::reset(std::string_view name, SetSource source) {
    CVar* var = find(name);
    if (var == nullptr) {
        return {SetStatus::Unknown, std::format("unknown cvar '{}'", name)};
    }
    if (source == SetSource::Console && var->hasFlag(CVarFlag::ReadOnly)) {
        return {SetStatus::ReadOnly, std::format("{} is read-only", var->name())};
    }
    return assign(*var, var->default_, false);
}

void CVarRegistry::resetAll() {
    for (auto& [key, var] : vars_) {
        assign(*var, var->default_, false);
    }
}

SetResult CVarRegistry::assign(CVar& var, CVarValue value, bool clamped) {
    if (var.value_ == value) {
        return {SetStatus::Unchanged, std::format("{} = {}", var.name(), var.toString())};
    }
    var.value_ = std::move(value);
    notify(var);
    if (clamped) {
        return {SetStatus::Clamped,
                std::format("{} clamped to {}", var.name(), var.toString())};
    }
    return {SetStatus::Ok, std::format("{} = {}", var.name(), var.toString())};
}

void CVarRegistry::notify(const CVar& var) {
    for (const auto& listener : var.listeners_) {
        listener(var);
    }
}

void CVarRegistry::onChange(std::string_view name, std::function<void(const CVar&)> listener) {
    CVar* var = find(name);
    if (var == nullptr) {
        throw std::invalid_argument(std::format("onChange: unknown cvar '{}'", name));
    }
    var->listeners_.push_back(std::move(listener));
}

void CVarRegistry::setCheatsEnabled(bool enabled) {
    cheatsEnabled_ = enabled;
    if (!enabled) {
        for (auto& [key, var] : vars_) {
            if (var->hasFlag(CVarFlag::Cheat)) {
                assign(*var, var->default_, false);
            }
        }
    }
}

std::vector<std::string> CVarRegistry::namesWithPrefix(std::string_view prefix) const {
    const std::string p = toLower(prefix);
    std::vector<std::string> out;
    // Sorted map: jump to the first key >= prefix and walk while it matches.
    for (auto it = vars_.lower_bound(p); it != vars_.end() && it->first.starts_with(p); ++it) {
        out.push_back(it->first);
    }
    return out;
}

std::string CVarRegistry::serializeArchived() const {
    std::string out;
    for (const auto& [key, var] : vars_) {
        if (var->hasFlag(CVarFlag::Archive) && var->isModified()) {
            out += std::format("set {} {}\n", key, quoteIfNeeded(var->toString()));
        }
    }
    return out;
}

} // namespace dbg
