# Phase 4 Implementation Plan — DeckFlow Web

## High-Level Overview

### Goal

Extend the existing Phase 3 two-deck mixer with the "DJ feel" features that make the app
usable for real beatmatching practice: variable playback speed (tempo), a cue point to
snap back to a marked position, manual loop regions that wrap the playhead seamlessly, and
visual markers on the waveform that show where those points sit.

### Scope

All changes are **purely additive**. No existing Phase 3 behaviour is altered — the
crossfader, EQ, filter, volume, and stereo graph continue to work exactly as they do today.
The four features below layer on top of the existing `DeckState`, reducer, audio graph, and
UI components.

### Architecture at a Glance

```
DeckState (deck.ts)           ← adds: cueNorm, loopIn, loopOut, looping
     │
     ├── buildDeckSignal       ← tempo scales the increment; loop wraps position with
     │   (deck.ts)               floored-modulo Elementary nodes
     │
     ├── reducer + UseDeck     ← new actions: SET_TEMPO, SET_CUE, JUMP_CUE,
     │   (useDeck.ts)            SET_LOOP_IN, SET_LOOP_OUT, TOGGLE_LOOP
     │
     ├── DeckControls          ← adds: TEMPO knob
     │   (components/)
     │
     ├── DeckPanel             ← adds: cue row (Set Cue / ↤ Cue) and
     │   (components/)            loop row (Loop In / Loop Out / Loop ON)
     │
     └── Waveform              ← adds: tinted loop region + IN / OUT / CUE
         (components/)            coloured vertical marker lines
```

### Feature Summary

| Feature | State fields added | Audio graph change | New UI |
|---|---|---|---|
| **Tempo** | `tempo` (already exists) | Increment already scaled by `tempo`; knob makes it usable | TEMPO knob in DeckControls |
| **Cue** | `cueNorm: number \| null` | None — cue is a seek target only | Set Cue / ↤ Cue buttons in DeckPanel |
| **Loop** | `loopIn`, `loopOut`, `looping` | Floored-modulo position wrap when `looping` is true | Loop In / Loop Out / Loop ON in DeckPanel |
| **Markers** | (reads existing state) | None | Waveform canvas overlay: lines + tinted region |

### Delivery Order

The four sub-tasks must be done in sequence because each one builds on the previous:

1. **State & reducer** — establishes the typed shape all other work reads from
2. **Audio graph** — wires new state fields into the Elementary signal graph
3. **UI controls** — surfaces the new state as interactive controls
4. **Waveform markers** — draws the state visually onto the canvas

---

## Feature 1 — Varispeed Tempo

### What It Is

A **TEMPO knob** per deck that scales the playback rate without any pitch correction —
tempo and pitch move together (varispeed). Slowing to 80% makes the track sound lower;
speeding to 120% makes it sound higher. This mirrors how vinyl pitch control works on
real turntables, and it is the deliberate scope choice stated in the spec (no WSOLA/
time-stretch required).

### How It Works in the Audio Graph

In [`src/deck.ts`](src/deck.ts), `buildDeckSignal` already computes:

```ts
const incPerSample = s.tempo / Math.max(1, totalFrames - 1);
```

The `tempo` field has always been in `DeckState` (initialised to `1.0`). In Phase 3 it
never changed. In Phase 4, wiring the TEMPO knob into the reducer is all that is needed —
the audio graph already does the right thing.

### State & Reducer Changes (`deck.ts` / `useDeck.ts`)

- `DeckState.tempo` already exists — **no new field required**.
- Add action `SET_TEMPO` that clamps the incoming value to `[0.5, 2.0]`.
- On `LOAD`, reset `tempo` back to `1.0` (already the case in the current reducer).
- Expose `setTempo(value: number)` on the `UseDeck` interface.

### UI Change (`DeckControls.tsx`)

Add a `Knob` component between FILTER and VOL labelled **TEMPO**:

- Range: `0.5` to `2.0`
- Default (double-click reset): `1.0`
- Display format: `${Math.round(v * 100)}%` (shows `100%` at normal speed)
- Driven by `deck.state.tempo` / `deck.setTempo`

### Files Touched

| File | Change |
|---|---|
| [`src/useDeck.ts`](src/useDeck.ts) | Add `SET_TEMPO` action + reducer case + `setTempo` callback |
| [`src/components/DeckControls.tsx`](src/components/DeckControls.tsx) | Add TEMPO `<Knob>` |

---

## Feature 2 — Cue Point

### What It Is

A single **in-mix cue point** per deck. The DJ presses **Set Cue** to stamp the current
playhead position; pressing **↤ Cue** later jumps back to it. This is the standard
"hot cue" / "cue return" found on every DJ controller. Only one cue point is stored
per deck (the spec's scope decision: no multi-cue bank).

### How It Works

Cue is entirely a seek operation — no audio graph change is needed. `JUMP_CUE` dispatches
a `SEEK` with `cueNorm` as the target, which bumps `seekGen` and resets `baseNorm` through
the existing transport mechanism.

### State & Reducer Changes (`deck.ts` / `useDeck.ts`)

New fields on `DeckState`:

```ts
cueNorm: number | null   // null = no cue set
```

Initial value: `null`. Reset to `null` on `LOAD`.

New actions:

| Action | Payload | Effect |
|---|---|---|
| `SET_CUE` | `norm: number` | Stores `norm` into `cueNorm` |
| `JUMP_CUE` | _(none)_ | If `cueNorm !== null`: sets `baseNorm = cueNorm`, bumps `seekGen` |

New callbacks on `UseDeck`:

- `setCue(position: number)` — called with the current playhead position
- `jumpCue()` — jumps to the stored cue point

### UI Change (`DeckPanel.tsx`)

A **cue row** added below the transport row:

```
[ Set Cue ]  [ ↤ Cue ]  Cue: 0:04
```

- **Set Cue**: disabled when no track loaded; turns **green** (`.btn.active`) once a cue
  is set to signal the point is armed.
- **↤ Cue**: disabled when `cueNorm === null` or no track loaded.
- **Cue label**: shows the cue time (`Cue: M:SS`) when set; hidden otherwise.
- Both buttons are styled with `.btn.ghost` baseline, matching the screenshot.

### Files Touched

| File | Change |
|---|---|
| [`src/deck.ts`](src/deck.ts) | Add `cueNorm` field to `DeckState` + `initialDeckState` |
| [`src/useDeck.ts`](src/useDeck.ts) | Add `SET_CUE` / `JUMP_CUE` actions + reducer cases + callbacks |
| [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx) | Add cue row below transport |
| [`src/index.css`](src/index.css) | Add `.btn.active` style (green highlight) |

---

## Feature 3 — Manual Loop

### What It Is

The DJ stamps a **Loop In** point and a **Loop Out** point, then toggles the loop on. While
the loop is active the playhead wraps seamlessly from Loop Out back to Loop In — the audio
never runs past the out point. Toggling the loop off exits at the current position and
resumes linear playback from there.

### How It Works in the Audio Graph

This is the only feature that changes the Elementary signal graph. When looping is active,
the `position` signal (output of `el.accum`) is passed through a **floored-modulo wrap**
built from Elementary primitives before being fed to `el.table` and the snapshot tap.

The formula (from spec §6 — using floored modulo rather than `el.mod` which is `fmod` and
would keep the dividend sign):

```
offset  = position - loopIn
len     = loopOut  - loopIn
wrapped = loopIn + offset - len * floor(offset / len)
```

Built with Elementary nodes:

```ts
const liConst  = el.const({ key: `${id}_loopIn`,  value: s.loopIn });
const lenConst = el.const({ key: `${id}_loopLen`, value: s.loopOut - s.loopIn });
const offset   = el.sub(rawPos, liConst);
const wrapped  = el.add(liConst, el.sub(offset, el.mul(lenConst, el.floor(el.div(offset, lenConst)))));
```

This is **guarded by a JS `if`** — the wrap nodes are only inserted into the graph tree
when `s.looping && s.loopIn !== null && s.loopOut !== null`. When the guard is false,
`rawPos` passes through to `el.table` unchanged. Because Elementary diffs the graph
structurally, toggling the loop reshapes the tree while the accumulator keeps its internal
state — no click, no reset.

**Loop exit re-basing**: when `TOGGLE_LOOP` turns looping OFF, the action must also set
`baseNorm` to the current playhead position and bump `seekGen`. This prevents the
accumulator from running on from a phase that was valid inside the loop but meaningless
outside it. The current position (from the `position` ref in `useDeck`) is passed as a
payload to `TOGGLE_LOOP`.

### State & Reducer Changes (`deck.ts` / `useDeck.ts`)

New fields on `DeckState`:

```ts
loopIn:  number | null   // normalized position of loop start
loopOut: number | null   // normalized position of loop end
looping: boolean         // whether the wrap is active
```

Initial values: `null`, `null`, `false`. All reset to defaults on `LOAD`.

New actions:

| Action | Payload | Effect |
|---|---|---|
| `SET_LOOP_IN` | `norm: number` | Sets `loopIn`; if looping and `norm >= loopOut`, clears `looping` |
| `SET_LOOP_OUT` | `norm: number` | Sets `loopOut`; if looping and `norm <= loopIn`, clears `looping` |
| `TOGGLE_LOOP` | `currentPos: number` | Flips `looping`; on exit: sets `baseNorm = currentPos`, bumps `seekGen` |

New callbacks on `UseDeck`:

- `setLoopIn()` — stamps the current playhead as loop-in
- `setLoopOut()` — stamps the current playhead as loop-out
- `toggleLoop()` — toggles loop; passes current `position` as the re-base value

### UI Change (`DeckPanel.tsx`)

A **loop row** added below the cue row:

```
[ Loop In ]  [ Loop Out ]  [ ⟳ Loop ON ]  0:21 - 0:42
```

- **Loop In**: stamps current position; disabled when no track loaded.
- **Loop Out**: stamps current position; disabled when no track loaded.
- **Loop ON**: disabled until both In and Out are set; shows with `.btn.active` highlight
  when `looping` is true; its label reflects state (`⟳ Loop ON` vs `Loop OFF`).
- **Range label**: shows `M:SS - M:SS` when both points are set.

### Files Touched

| File | Change |
|---|---|
| [`src/deck.ts`](src/deck.ts) | Add `loopIn`, `loopOut`, `looping` to `DeckState` + `initialDeckState`; add loop-wrap logic inside `buildDeckSignal` |
| [`src/useDeck.ts`](src/useDeck.ts) | Add loop actions + reducer cases + callbacks |
| [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx) | Add loop row below cue row |

---

## Feature 4 — Waveform Markers

### What It Is

Visual feedback on the waveform canvas for the cue point and loop region: three coloured
vertical lines and a tinted highlight band drawn directly onto the same `<canvas>` element
that already shows the waveform and the playhead.

| Marker | Colour | Label |
|---|---|---|
| Loop In | Green `#4caf50` | `IN` |
| Loop Out | Orange `#ff9800` | `OUT` |
| Cue point | Yellow `#ffe066` | `CUE` |
| Loop region fill | `rgba(100, 200, 100, 0.15)` | _(no label)_ |

### How It Works

All markers use **the same coordinate mapping** already used for the playhead:

```ts
const markerX = ((norm * total - start) / win) * cssW;
```

Where `total` = offscreen bitmap width, `start` / `win` come from the existing `windowFor`
helper, and `cssW` is the canvas CSS width. Markers outside the current zoom window
(`markerX < 0` or `markerX > cssW`) are simply not drawn.

Drawing order inside `draw()`:

1. `ctx.drawImage` — waveform blit (existing)
2. Loop region fill rectangle (new)
3. Loop In / Loop Out / Cue lines + labels (new)
4. Playhead line (existing — stays on top)

This order ensures markers sit above the waveform but the playhead always remains the
topmost element.

### Component Change (`Waveform.tsx`)

Extend the `Props` interface:

```ts
cueNorm?:  number | null
loopIn?:   number | null
loopOut?:  number | null
```

Add the three new props to the `draw` `useCallback` dependency array so the canvas
redraws whenever any marker changes.

Inside `draw()`, after the `drawImage` call:

- **Loop region**: if `loopIn` and `loopOut` are both non-null, compute their canvas X
  positions and `fillRect` with a semi-transparent green.
- **Loop In line**: if `loopIn` is non-null, stroke a green vertical line + small `IN`
  label at the top.
- **Loop Out line**: if `loopOut` is non-null, stroke an orange vertical line + `OUT`
  label.
- **Cue line**: if `cueNorm` is non-null, stroke a yellow vertical line + `CUE` label.

### Prop Threading (`DeckPanel.tsx`)

The `<Waveform>` JSX call in `DeckPanel` already has access to `deck.state` and
`deck.position`. Add the three new props:

```tsx
<Waveform
  peaks={track?.peaks ?? null}
  position={deck.position}
  onSeek={deck.seek}
  cueNorm={deck.state.cueNorm}
  loopIn={deck.state.loopIn}
  loopOut={deck.state.loopOut}
/>
```

### Files Touched

| File | Change |
|---|---|
| [`src/components/Waveform.tsx`](src/components/Waveform.tsx) | Extend `Props`; add marker drawing logic inside `draw()` |
| [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx) | Pass `cueNorm`, `loopIn`, `loopOut` to `<Waveform>` |

---

## Sub-Task Checklist (Implementation Order)

| # | Sub-Task | Key Files | Status |
|---|---|---|---|
| 1 | Extend `DeckState` + reducer actions for cue and loop | `deck.ts`, `useDeck.ts` | [ ] pending |
| 2 | Wire varispeed + floored-modulo loop wrap into audio graph | `deck.ts` | [ ] pending |
| 3 | Add TEMPO knob, cue row, loop row to UI | `DeckControls.tsx`, `DeckPanel.tsx`, `index.css` | [ ] pending |
| 4 | Draw cue/loop markers on the waveform canvas | `Waveform.tsx`, `DeckPanel.tsx` | [ ] pending |
