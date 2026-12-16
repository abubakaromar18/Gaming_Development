# 036 — Animation State Machine

> A character animator like the one inside a game engine: states, conditions, triggers, crossfades and interruptions, with a live view of the graph while you play.

**Stack:** C# + MonoGame · **Level:** Intermediate · **Track:** Graphics & Animation

## What it is

A small sword fighter that can walk, run, crouch, jump, fall, land, chain a two-hit combo, flinch, die and get up again. Everything you see it do is chosen by one animator graph: 10 states and about 30 transitions. The upper half of the window draws that graph live. The current state fills with green as it blends in, the previous one drains, and the panels show every parameter, the blend progress and the event log.

Press **B** to turn blending off and see what it was hiding, or **T** for slow motion to watch single blends.

```
 ┌────────┐        ┌──────┐     ┌──────┐      PARAMETERS          EVENTS
 │ FIDGET │────────│ RISE │─────│ FALL │      SPEED      0          FOOTSTEP
 └────────┘╲      ╱└──────┘╲   ╱└──────┘      GROUNDED   TRUE     > SLASH
        ┌────────────┐    ┌──────┐            ATTACK     ARMED      HIT
        │▓▓LOCOMOTION│────│ LAND │            BLEND ███████░░░
        └────────────┘    └──────┘            FROM SLASH
 ┌────────┐╱      ╲┌───────┐    ┌──────────┐
 │ CROUCH │────────│▓ SLASH│────│ UPPERCUT │
 └────────┘        └───────┘    └──────────┘
                    ██
                   ▐█▌▄▄▄▄──    ▄█▄
                   ╱ ╲         ──█──              ▄▄▄▄▄▄▄▄▄▄▄
 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┷━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

## Gaming technique

A character with ten animations has ninety possible switches between them. Writing those as `if` statements in the player code gets unmanageable quickly, and switching clips instantly makes the body *pop* from one pose to another. An **animation state machine** solves both. Each state plays a motion, each transition says when to leave and how long to crossfade, and gameplay code only reports facts. Unity's Animator Controller, Unreal's Animation Blueprints and Godot's AnimationTree are all built on this idea.

**Conditions and parameters.** Gameplay writes to a small typed blackboard (`Speed`, `Grounded`, `VelocityY`…). A transition fires when all of its conditions hold. The fighter never says "play the fall clip". It says "not grounded, moving down", and the graph decides.

**Triggers with a buffer.** A trigger is a bool that the transition consumes. The classic trigger bug is a stale one: you press attack in mid-air, nothing uses it, and the swing comes out two seconds later. Here every trigger has a lifetime. `Attack` stays armed for 0.25 s, so a press just before landing works, and then it expires.

**Exit time.** Some transitions also wait for a point in the source clip. In a one-shot it is a minimum: `Slash → Uppercut` needs a buffered attack *and* 50% of the swing, and that pair of rules is the combo window. In a looping state it is a point in the cycle that passes once per loop.

**Blend timings.** The numbers are a trade between smooth and responsive, and the graph picks them by what the player is waiting for:

| Transition | Blend | Why |
|---|---|---|
| anything → Hurt | 0.04 s | An impact should look like one |
| Locomotion → Rise, Slash | 0.05 s | The player pressed a button and wants to see it |
| Locomotion ↔ Crouch | 0.12–0.16 s | Ordinary change of posture |
| Rise → Fall | 0.18 s, smoothstep | Nobody is waiting; the arc should look soft |
| Death → Locomotion | 0.6 s, smoothstep | Doubles as a get-up animation |

**Interruptions.** What if you get hit halfway through a blend? Each transition declares who may cut in: any-state transitions, the source's other transitions, the destination's, or nobody. When one does, the mixed pose of that instant is **frozen** and used as the new source, so the motion stays continuous.

**Blend tree.** Idle, walk and run are one state, mixed by speed. All three clips share a normalized clock, and the cycle length is blended along with the poses. Both walk and run plant the front foot at 0 and the back foot at 0.5, so the legs never cancel out on the way from one to the other.

**Clip events.** Damage lands on the swing's `Hit` marker, not on the button press, and footstep dust comes from `Footstep` markers. Only the current state emits markers, so a swing you were knocked out of can't still connect.

## Software engineering concepts

- **Shared definition, small instances (flyweight):** `AnimatorDefinition` is immutable and holds the whole graph. `Animator` holds only what one character needs: two playback times, a blend timer, parameters and one pose. A crowd can share a single definition.
- **Builder with fail-fast validation:** the fluent `AnimatorBuilder` resolves names once, in `Build()`, and reports *every* problem in one exception. It catches unknown names, conditions of the wrong type, transitions that would always fire, self-transitions without a trigger, and unreachable states. These mistakes otherwise look like "the animation just doesn't play".
- **One-way data flow:** the fighter writes parameters and reads back only a state *tag* (`Rooted`) and events. Retiming the combo or adding a third swing is a change to `FighterGraph.cs` alone.
- **Strategy for motions:** the state machine knows only the abstract `Motion`. A single clip and a 1D blend tree are two implementations, and a 2D blend tree would be a third without touching any transition code.
- **Allocation-free hot path:** `Pose` is a C# 12 `[InlineArray]` struct, so sampling and blending stay on the stack, and the event list is reused. A test asserts zero bytes allocated over 600 steps. It caught `Enum.HasFlag` boxing in unoptimized builds.
- **Property-style stress test:** 60,000 steps of random button mashing must visit all ten states and never move a joint more than 50° in one 1/120 s step (the measured maximum is about 48°, into the 0.04 s flinch). The same run with blending off reaches 158°, which shows the test really detects pops.
- **Injected time and randomness:** `Step(dt)` never reads a clock, and the seeded `Random` is passed in. The same input delivered at 120, 60, 30 and 15 fps ends in exactly the same pose.

**Trade-offs**

- **The logical state changes when a blend *starts*.** Gameplay sees "attacking" on the very step that takes the press, whatever the blend time. Unity does the opposite and reports the old state until the blend ends. That matches the picture better but makes long blends feel like input lag.
- **Freezing the pose on interruption** costs a moment of stillness in the source, which is hard to notice over 0.05–0.2 s. Keeping a stack of live blends avoids that, but its cost grows with every interruption. Inertialization (used in *Gears of War 4*) is smoother than both and needs joint velocities.
- **One transition per step.** A cycle of always-true transitions can flicker but can never hang the game. The cost is that a chain of instant transitions takes several steps.
- **Plain lerp of joint angles.** These joints have limits, so the shortest arc could pass through an impossible pose. It only works because clips are authored without wrap-around. 3D rigs need quaternions.
- **Monotone cubic keys** can't overshoot, so a knee never bends backwards between two keys, but they also can't add follow-through. Overshoot has to be keyed by hand.
- **A graph in code** gets compiler checks and diffs well, but designers can't edit it. A data file could feed the same builder.

## Architecture

```mermaid
flowchart LR
  subgraph Desktop[CharacterAnimator.Desktop · MonoGame]
    Dev[DeviceInput] --> Host[AnimatorGame]
    SBC[SpriteBatchCanvas]
  end
  subgraph Core[CharacterAnimator.Core · no framework]
    Session[DemoSession<br/>fixed 120 Hz steps] --> Fighter
    Fighter -- parameters --> Animator
    Animator -- tag, events --> Fighter
    Animator -- hit / footstep --> Session
    Graph[FighterGraph] -- AnimatorBuilder --> Def[AnimatorDefinition]
    Def --> Animator
    Clips[AnimationClip<br/>BlendTree1D] --> Def
    Animator -- Pose --> Figure[Figure.Solve] --> Scene[SceneRenderer<br/>GraphView] --> Canvas[[ICanvas]]
  end
  Host -- frame time + FighterInput --> Session
  Host -- draw --> Scene
  SBC -. implements .-> Canvas
```

One animator step:

```
 advance current + source ─► emit markers of current ─► blend finished?
   ─► first transition that can fire: any-state ► source* ► current*   (* if the running blend allows it)
   ─► consume triggers, freeze the pose if mid-blend, enter the new state
   ─► age trigger buffers ─► sample at most two motions and blend
```

## Build, run, and test

```bash
# install: .NET 8 SDK (https://dot.net). MonoGame comes from NuGet on the first build.

# run
dotnet run --project src/CharacterAnimator.Desktop
dotnet run --project src/CharacterAnimator.Desktop -- 42     # fixed seed

# test (core only, headless, 74 tests)
dotnet test tests/CharacterAnimator.Core.Tests

# test without NuGet access: same test files, in-repo xUnit stand-in
OfflineHarness=true dotnet run --project tests/CharacterAnimator.Core.Tests
OfflineHarness=true dotnet run --project tests/CharacterAnimator.Core.Tests -- Combo   # filter by name
```

| Key | Action | | Key | Action |
|---|---|---|---|---|
| ←/→ or A/D | walk | | H | get hurt |
| Shift | run | | K | die / revive |
| ↓ or S | crouch | | B | blending on/off |
| Space | jump | | T | slow motion |
| J (twice for the combo) | attack | | Esc | quit |

Gamepad: left stick, right trigger to run, A jump, X attack, B hurt, Y die/revive.

**What was verified for this commit:** the core and all 74 tests were built and run on .NET 8 with the offline harness, in a Linux sandbox without NuGet access. Frames from the core renderer were rasterized headlessly and checked by eye. The MonoGame host was type-checked against a stub of the MonoGame API it uses, but not compiled against the real package or run. `dotnet test` with real xUnit also needs NuGet access and was not run.

## Project structure

```
CharacterAnimator.sln
Directory.Build.props                 # shared settings, offline restore
src/
├── CharacterAnimator.Core/           # no MonoGame reference
│   ├── StateMachine/
│   │   ├── Animator.cs               # runtime: playback, transitions, blending, events
│   │   ├── AnimatorDefinition.cs     # immutable graph shared by all instances
│   │   ├── AnimatorBuilder.cs        # fluent construction and validation
│   │   ├── TransitionBuilder.cs      # conditions, exit time, blend, interruption
│   │   ├── Transition.cs             # edges, conditions, interruption flags
│   │   └── Parameters.cs             # typed blackboard with buffered triggers
│   ├── Clips/                        # AnimationClip (monotone cubic keys), Motion, BlendTree1D
│   ├── Poses/                        # Pose (inline array), Figure (joint positions)
│   ├── Character/
│   │   ├── FighterGraph.cs           # ← the file to tune: states, rules, blend times
│   │   ├── FighterClips.cs           # key poses authored in code
│   │   ├── Fighter.cs                # movement; writes parameters, reads events
│   │   └── Stage.cs, Dummy.cs, DustPool.cs, FighterInput.cs
│   ├── Simulation/                   # FixedStepper, DemoSession
│   └── Rendering/                    # ICanvas, scene, figure, live graph view, pixel font
└── CharacterAnimator.Desktop/        # MonoGame window, devices, SpriteBatch canvas
tests/CharacterAnimator.Core.Tests/
├── AnimatorTests.cs                  # conditions, blends, exit times, triggers, interruption, events
├── DefinitionTests.cs                # builder validation
├── ClipTests.cs                      # interpolation, looping, blend trees, joint limits
├── FighterTests.cs                   # the real graph through player input, stress, allocations
└── OfflineHarness/                   # xUnit stand-in and runner (offline mode only)
```

## Possible extensions

- **Layers with joint masks**, so the upper body can attack while the legs keep running
- **Inertialized blending** in place of the frozen pose
- **2D blend trees** for strafing, and additive motions such as breathing or aiming
- **Sub-state machines**, to group the combat states behind a single node
- **A JSON graph format** that feeds `AnimatorBuilder` and reloads while the game runs
- **A general bone hierarchy** in place of the fixed figure (project 037) and foot placement with IK (project 038)
