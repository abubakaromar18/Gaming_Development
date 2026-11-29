# 019 — Typed Event Bus

> A small arcade game where the simulation only *announces facts*, and score, audio, and HUD react through a compile-time-checked pub/sub bus. None of them knows the others exist.

**Stack:** TypeScript · **Level:** Starter · **Track:** Foundations

## What it is

**Comet Catcher**: slide a basket along the bottom of the screen, catch falling stars (gold ones are worth 5×), and dodge rocks. Every 5 catches in a row raises the multiplier, and a miss or a hit breaks it. Three rock hits end the run. Waves speed things up every 20 seconds.

The game is a vehicle for the real subject, a typed event bus. The simulation never calls the score code, the sound code, or the HUD. It enqueues events like `starCaught { x, y, kind }`, and independent systems subscribe to them. Press **M** and the whole audio system is unsubscribed from the bus mid-game. Nothing else notices. Press **E** for a live overlay of every event going across the bus.

```
 000340  x3                    ♥♥
 best 910           wave 2 · sound on
 ┌─────────────────────────────────┐
 │ #41 starCaught x=212 y=597 kind=star
 │ #42 scoreChanged score=340 delta=30
 │ #43 rockHit x=180 y=598 livesLeft=2
 │ #44 comboBroken combo=7          │
 └─────────────────────────────────┘
          ★            ✦
     ◆                      ★
                 ▌▀▀▀▀▀▀▐
```

All graphics are canvas polygons and all sounds are Web Audio oscillator recipes. There are no asset files.

## Gaming technique: event-driven game systems

When the ball scores in a naïve game, the collision code updates the score, plays a sound, shakes the camera, bumps an achievement counter, and refreshes the UI. Every new feature adds another call into gameplay code, and gameplay ends up depending on everything.

An **event bus** (also called a message bus, signal hub, or observer registry) reverses that dependency. Gameplay publishes *what happened*, and each feature subscribes to the facts it cares about:

| Event (from the simulation) | Score | Audio | HUD | Event log |
|---|---|---|---|---|
| `starCaught` | +points, combo++ → `scoreChanged`, `comboChanged` | chime, panned by x | | ✓ |
| `starMissed`, `rockHit` | break combo → `comboBroken` | crash (rock) | lives, red flash, "ouch" | ✓ |
| `waveAdvanced` | | sweep | "WAVE n" banner | ✓ |
| `gameOver` | save best → `highScore` | jingle | result screen | ✓ |

Systems can also *produce* events. `ScoreSystem` turns `starCaught` into `scoreChanged`, so the HUD shows points and the audio plays a rising tone on `comboChanged` without either one knowing the scoring rules.

Shipped engines use the same idea at many scales: Unity's `UnityEvent` and ScriptableObject event channels, Unreal's delegates and the Gameplay Message Subsystem, Godot's signals, and the event queues described in *Game Programming Patterns* ("Event Queue" and "Observer"). Achievement systems, analytics, tutorials, and accessibility features (subtitles for sound cues) are classic subscribers, because they need to know about everything but should touch nothing.

### Immediate vs. queued dispatch

The bus supports both, and the difference matters in games:

- **`emit` (immediate, depth-first).** Listeners run *inside* the emitter's call stack. It's simple and has zero latency, but a listener may see the world half-updated (in the middle of the collision loop), and a listener that emits can re-enter the code that emitted.
- **`enqueue` + `flush` (deferred, breadth-first).** The simulation queues events while it steps. The loop calls `flush()` once per tick, after the world is consistent. Events queued by listeners during a flush (like `scoreChanged`) are delivered in the same flush, in FIFO order. This is what the game uses:

```
tick(dt):  game.update(dt)  ──enqueue──▶ [starCaught, rockHit]
           bus.flush()      ──deliver──▶ score, audio, hud, log
                                         score enqueues [scoreChanged, comboBroken] → delivered in this flush
           hud.update(dt)   (fade popups, flash, banner)
```

## Software engineering concepts

- **Event map as the contract.** `GameEvents` in `core/events.ts` is a single type, `{ starCaught: {...}; paused: void; ... }`. `EventBus<E>` is generic over it, and every method is generic over `K extends keyof E`. Typos in event names, wrong payload shapes, missing payloads, and listeners with the wrong parameter type are all **compile errors**. `PayloadArgs<P>` uses a conditional tuple type so `void` events are emitted with no argument (`bus.emit("paused")`). The type behavior is tested: `eventBus.test.ts` has `@ts-expect-error` lines that `tsc` (run on `tests/` too) verifies, plus `expectTypeOf` assertions.
- **Interface segregation.** The simulation depends on `Publisher<GameEvents>` (it can only emit). `HudModel` and `AudioSystem` depend on `Subscriber<GameEvents>` (they can only listen). `EventLog` only needs `onAny`. Each module asks for the smallest capability it uses, so the type system documents who talks to whom.
- **Composition root.** `app.ts` is the only file that imports every system. It also defines the per-tick order: simulate, flush, age the HUD. It has no DOM, so the integration test runs the *fully wired* game headlessly with a bot, and checks that score, HUD, the `scoreChanged` stream, and the played sounds all agree.
- **Decoupling, proven by test.** `app.test.ts` plays the same seed three times: with audio, with audio detached partway through, and with no audio sink at all. Score, elapsed time, and every score delta are identical.
- **Well-defined dispatch semantics.** These are the edge cases that bite real event systems, and each one has a test:
  - Listeners are snapshotted per dispatch. One added during dispatch waits for the next event. One removed during dispatch is skipped at once (an `active` flag, not array surgery during iteration).
  - `once` listeners are removed before they're invoked, so re-emitting from inside them can't double-fire.
  - Priority ordering, stable for ties (insertion keeps subscription order).
  - Error isolation: a throwing listener doesn't starve the others. With `onListenerError`, errors are reported and the frame continues. Without it, all listeners still run, then the error (or an `AggregateError`) is rethrown. A throw during `flush` keeps the unprocessed events.
  - Loop guards: `maxEventsPerFlush` catches A→B→A feedback through the queue, and `maxEmitDepth` catches recursive `emit`. A re-entrant `flush()` is refused.
- **Disposal.** `on` returns an idempotent `Unsubscribe`. Each system gathers its subscriptions with `combine(...)` and exposes `dispose()`, which is how mute works and how you avoid the classic "listener from the previous level still firing" leak.
- **Injected time, randomness, and I/O.** `CometGame.update(dt, input)` takes time explicitly and sub-steps large frames (`maxStep`) so rocks can't tunnel through the basket. Spawns come from a seeded `mulberry32` passed to `start(rng)`, so a seed reproduces the exact event stream (tested). The high score goes through a `HighScoreStore` interface: in-memory in tests, and `localStorage` (guarded with try/catch) in the browser. Sound goes through `SoundSink`.

**Trade-offs**
- **Indirection hides control flow.** "Who handles `rockHit`?" is answered by search, not by reading the call site. The event log overlay and the typed event map are the mitigations. For two tightly related pieces of code, a direct call is clearer, so use a bus at module boundaries, not everywhere.
- **Ordering between subscribers is implicit.** If the HUD had to read `ScoreSystem` state when handling `starCaught`, it would depend on subscription order. The design avoids that: derived facts are re-published as their own events (`scoreChanged`), and `priority` exists for the rare case that really needs it.
- **Queued events are one step stale by design.** Listeners react after the step, not during it. That's right for score, sound, and UI. Something like "cancel this damage" needs a synchronous hook (`emit`, or a direct call) instead.
- **Payloads are snapshots, not references.** Events carry plain values (positions, counts), not the game object. This costs a few small allocations per event, but listeners can't mutate the simulation or hold references to objects that are later destroyed.
- **A global singleton bus** is the common shortcut. This project passes the bus explicitly, so tests can build isolated buses and nothing has hidden state between runs.

## Architecture

```mermaid
flowchart LR
  Keys[Keyboard] --> Main[main.ts: fixed-step rAF loop]
  Main -->|"tick(dt, input)"| App["app.ts (composition root)"]
  App --> Game["core/game: CometGame<br/>(Publisher only)"]
  Game -->|enqueue| Bus(("core/eventBus<br/>EventBus&lt;GameEvents&gt;"))
  App -->|flush| Bus
  Bus --> Score["systems/score"]
  Score -->|"enqueue scoreChanged,<br/>comboChanged, highScore"| Bus
  Bus --> Audio["systems/audio"] --> Sink["platform/webAudioSink"]
  Bus --> Hud["systems/hud (view model)"]
  Bus -->|onAny| Log["systems/eventLog"]
  Score --> Store["platform/localStorageStore"]
  Main --> Render["view/render"]
  Game -.view.-> Render
  Hud -.snapshot.-> Render
  Log -.entries.-> Render
```

## Build, run, and test

```bash
npm install
npm run dev        # play at http://localhost:5173 (add ?seed=42 for a reproducible run)
npm test           # 51 unit + integration tests (Vitest)
npm run typecheck  # tsc over src/ and tests/, including the @ts-expect-error type tests
npm run build      # typecheck + production bundle
```

Controls: ←/→ or A/D move · SPACE start / restart · P or Esc pause · M mute (detaches the audio system) · E event-log overlay.

## Project structure

```
src/
├── core/
│   ├── eventBus.ts           # EventBus<E>: on/once/onAny, emit, enqueue/flush, guards, combine()
│   ├── events.ts             # GameEvents: the event map shared by every system
│   ├── game.ts               # CometGame simulation (depends only on Publisher<GameEvents>)
│   ├── config.ts             # GameConfig + validation
│   └── rng.ts                # seeded mulberry32
├── systems/
│   ├── score.ts              # score, combo, multiplier, high score (consumes and produces events)
│   ├── audio.ts              # event → sound cue mapping behind a SoundSink interface
│   ├── hud.ts                # HUD view model: mirrored values + popups, flash, banner
│   └── eventLog.ts           # ring buffer of recent events via onAny
├── platform/
│   ├── webAudioSink.ts       # procedural Web Audio synthesis
│   └── localStorageStore.ts  # guarded localStorage high score
├── view/render.ts            # canvas drawing (reads state, subscribes to nothing)
├── app.ts                    # composition root and tick order (no DOM)
└── main.ts                   # browser shell: input, fixed-step loop
tests/
├── eventBus.test.ts          # typing, ordering, priority, once, mutation during dispatch, errors, queue, guards
├── game.test.ts              # catches, misses, hits, game over, waves, pause, determinism, anti-tunneling
├── systems.test.ts           # score/combo rules, audio cues with a fake sink, HUD model, event log
├── app.test.ts               # fully wired autoplayed runs; detaching audio changes nothing
└── helpers.ts                # recording bus, quiet config
```

## Possible extensions

- **Replay and telemetry:** record the `onAny` stream with tick numbers, then rebuild a run's score and HUD by replaying events into fresh systems without the simulation.
- **Achievements** as one more subscriber ("catch 3 golden stars in one wave"), persisted through the same store pattern, with zero changes to the game.
- **Cancellable or awaited events:** a synchronous `request/response` channel for "may I take damage?" alongside the fire-and-forget bus.
- **Scoped buses:** a per-level child bus that forwards to the global one and is disposed with the level.
- **Benchmarks:** listener-array vs. `Set` storage, and allocation per event, with thousands of subscribers.
- **Accessibility subscriber:** on-screen captions for every audio cue ("✦ chime") driven by the same events the audio uses.
