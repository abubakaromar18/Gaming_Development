#pragma once

namespace dbg {

class Console;

// Registers the engine-agnostic commands every console needs:
//   help [name]       cmdlist [prefix]    cvarlist [prefix]
//   set <cvar> <val>  get <cvar>          reset <cvar|*>     toggle <bool cvar>
//   echo <text...>    clear               alias [name ["body"]]   unalias <name>
// Also registers the `sv_cheats` cvar, wired to CVarRegistry::setCheatsEnabled.
void registerBuiltins(Console& console);

} // namespace dbg
