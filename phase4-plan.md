# Phase 4 Implementation Plan

## Overview

Phase 4 adds the "DJ feel" to the existing P3 two-deck mixer: **varispeed tempo control**,
**in-mix cue point**, and **manual loops** (floored-mod wrap). A waveform overlay shows
cue and loop markers as coloured vertical lines and a tinted loop region.

The work is purely additive — no existing P3 behaviour changes. All four sub-tasks build
on each other in order: audio model first, then transport logic, then UI controls,
then the waveform overlay.

---

## Sub-Task 1 — Extend DeckState with tempo, cue, and loop fields

**Status:** [ ] pending

**Intent**
Add the three new pieces of transport state to `DeckState` and its initial value so the
rest of the app has a typed shape to work from.

**Expected Outcomes**
- `DeckState` in `deck.ts` carries `tempo` (already exists at 1.0), `cueNorm: number | null`,
  `loopIn: number | null`, `loopOut: number | null`, and `looping: boolean`.
- `initialDeckState` initialises all new fields to their "off" defaults.
- `LOAD` reducer case in `useDeck.ts` resets cue and loop fields when a new track is loaded.
- TypeScript compiles with no new errors (`npm run build`).

**Todo List**
1. In [`src/deck.ts`](src/deck.ts), add `cueNorm: number | null`, `loopIn: number | null`,
   `loopOut: number | null`, and `looping: boolean` to the `DeckState` interface.
   (`tempo` is already present.)
2. In `initialDeckState`, set `cueNorm: null`, `loopIn: null`, `loopOut: null`,
   `looping: false`.
3. In [`src/useDeck.ts`](src/useDeck.ts), add new `Action` variants:
   `SET_TEMPO`, `SET_CUE`, `JUMP_CUE`, `SET_LOOP_IN`, `SET_LOOP_OUT`, `TOGGLE_LOOP`.
4. Implement each case in the `reducer`. Key rules:
   - `SET_TEMPO` clamps the value (e.g. 0.5..2.0).
   - `SET_CUE` stores the current `position` (passed as payload) into `cueNorm`.
   - `JUMP_CUE` seeks to `cueNorm` (bumps `seekGen`, sets `baseNorm`).
   - `SET_LOOP_IN` / `SET_LOOP_OUT` store normalized positions.
   - `TOGGLE_LOOP` flips `looping`; when turning loop OFF, also re-bases the transport
     to the current playhead so audio continues from that spot (see §6 of the spec).
5. Expose `setTempo`, `setCue`, `jumpCue`, `setLoopIn`, `setLoopOut`, `toggleLoop`
   on the `UseDeck` interface and implement them as `useCallback` dispatchers.

**Relevant Context**
- [`src/deck.ts`](src/deck.ts) — `DeckState` interface and `initialDeckState`.
- [`src/useDeck.ts`](src/useDeck.ts) — `Action` union, `reducer`, `UseDeck` interface,
  and `useCallback` dispatcher pattern already used for `setVolume`, `setEq`, `setFilter`.
- Spec §6: loop exit must re-base the transport so playback does not jump.

---

## Sub-Task 2 — Wire varispeed and loop wrap into the audio graph

**Status:** [ ] pending

**Intent**
Update `buildDeckSignal` in `deck.ts` so that:
- The transport increment is scaled by `tempo` (varispeed — already stubbed: `incPerSample`
  multiplies `s.tempo`, which currently is always 1.0).
- When `looping` is true, the position signal wraps inside `[loopIn, loopOut)` using a
  floored-modulo expression built from Elementary nodes, as described in spec §6.

**Expected Outcomes**
- Changing `tempo` to 0.8 slows playback and pitch together; 1.2 speeds both up.
- When `looping` is true and `loopIn`/`loopOut` are set, the playhead wraps seamlessly at
  `loopOut` back to `loopIn`.
- When `looping` is false, playback is linear (current behaviour unchanged).
- No audio clicks on loop toggle because Elementary diffs the graph structurally; the
  accumulator keeps its state across the diff.

**Todo List**
1. The `incPerSample` line in `buildDeckSignal` already multiplies by `s.tempo` — confirm
   it reads `s.tempo` (not a hardcoded `1`).
2. Implement the floored-modulo loop wrap. Per spec §6:
   - `len = loopOut - loopIn`
   - `wrapped = loopIn + (pos - loopIn) - len * floor((pos - loopIn) / len)`
   - Use `el.sub`, `el.mul`, `el.floor` (or equivalent) with keyed consts for `loopIn`,
     `len`.
   - Guard with a JS `if (s.looping && s.loopIn !== null && s.loopOut !== null)` so the
     wrap nodes are only added when looping is active. When not looping, `position` passes
     through unchanged — Elementary's diff keeps the accumulator state.
3. Pass the (potentially wrapped) `position` signal to the `el.table` reads and
   the `el.snapshot` tap.
4. Add keyed `el.const` nodes for `loopIn` and `loopOut` so Elementary can diff them
   (e.g. keys `${id}_loopIn`, `${id}_loopOut`).

**Relevant Context**
- [`src/deck.ts`](src/deck.ts:118) — `buildDeckSignal`, specifically the `incPerSample`
  and `position` lines.
- Spec §6 — floored modulo formula and the note that `el.mod` is `fmod` (keeps sign),
  so the floored form must be built manually.
- The existing `seekTrig` / `base` / `accum` pattern is the transport to wrap *around*.

---

## Sub-Task 3 — Add tempo knob, cue buttons, and loop buttons to the UI

**Status:** [ ] pending

**Intent**
Expose the new transport controls to the user:
- **TEMPO knob** in `DeckControls` (next to FILTER, as seen in the screenshots).
- **Set Cue / ↤ Cue** buttons in `DeckPanel` (below the transport row).
- **Loop In / Loop Out / Loop ON** buttons in `DeckPanel` (below the cue row).

**Expected Outcomes**
- The TEMPO knob in `DeckControls` ranges 50%–200% (value 0.5..2.0), displays as a
  percentage (e.g. `100%`), and resets to 1.0 on double-click.
- "Set Cue" captures the current playhead position; "↤ Cue" jumps back to it.
  Both are disabled when no track is loaded. "Set Cue" turns green when a cue point is set
  (matching the screenshot).
- "Loop In" stamps the current position as loop-in; "Loop Out" stamps loop-out.
- "Loop ON" toggles the loop; it is visually active (highlighted) when looping, and
  disabled until both In and Out are set. The current loop range (e.g. `0:21 - 0:42`) is
  shown beside the button.
- `UseDeck` is extended in sub-task 1 to provide all needed callbacks.

**Todo List**
1. In [`src/components/DeckControls.tsx`](src/components/DeckControls.tsx), add a
   `Knob` for TEMPO after the FILTER knob, using `deck.state.tempo` and `deck.setTempo`.
   Format: `v => `${Math.round(v * 100)}%``. Range 0.5..2.0, defaultValue 1.
2. In [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx):
   a. Below the transport `<div>`, add a cue row: "Set Cue" button calls
      `deck.setCue(deck.position)`, "↤ Cue" calls `deck.jumpCue()`, and show
      "Cue: X:XX" when a cue is set. Apply a green/accent style to "Set Cue" when
      `deck.state.cueNorm !== null`.
   b. Below the cue row, add a loop row: "Loop In" calls `deck.setLoopIn(deck.position)`,
      "Loop Out" calls `deck.setLoopOut(deck.position)`, "⟳ Loop ON" calls
      `deck.toggleLoop()` (disabled if either loopIn or loopOut is null). Show the
      active loop range in seconds beside the toggle.
3. In [`src/index.css`](src/index.css), add minimal styles for the cue row, loop row,
   and the active-loop button highlight (e.g. `.btn.active` with `var(--accent)` bg).
4. Wire `setTempo`, `setCue`, `jumpCue`, `setLoopIn`, `setLoopOut`, `toggleLoop` through
   `DeckPanel` props — they already come from `UseDeck` after sub-task 1.

**Relevant Context**
- Screenshots `images/phase4-feature1.png` through `images/phase4-feature4.png` show the
  expected layout.
- [`src/components/DeckControls.tsx`](src/components/DeckControls.tsx) — TEMPO knob slot
  is visible in the screenshots between FILTER and VOL.
- [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx) — transport row is the
  insertion point for cue and loop rows.
- [`src/index.css`](src/index.css) — existing `.btn.ghost` / `.btn.start` / `.btn.stop`
  patterns to follow for `.btn.active`.

---

## Sub-Task 4 — Draw cue and loop markers on the Waveform canvas

**Status:** [ ] pending

**Intent**
Overlay the waveform canvas with:
- A **tinted region** between `loopIn` and `loopOut` (semi-transparent fill).
- A **green vertical line** at `loopIn` labelled "IN".
- An **orange vertical line** at `loopOut` labelled "OUT".
- A **yellow vertical line** at `cueNorm` labelled "CUE".

All markers are drawn in the same `draw()` callback, after the waveform blit and before
the playhead line, so they appear on top of the waveform and under the playhead.

**Expected Outcomes**
- When a cue is set, a yellow line with "CUE" label appears at the correct position in
  the waveform view (respects the current zoom window).
- When loop in/out are set, the tinted region and green/orange lines appear.
- All markers scroll correctly with the zoom window (they use the same
  bucket-to-canvas coordinate mapping as the playhead).
- Markers are not drawn when their value is `null`.

**Todo List**
1. Extend the `Waveform` component's `Props` interface to accept:
   `cueNorm?: number | null`, `loopIn?: number | null`, `loopOut?: number | null`.
2. Add these props to the `draw()` dependency array and `useCallback` signature.
3. In the `draw()` function, after the `ctx.drawImage` blit and before drawing the
   playhead, add:
   a. If both `loopIn` and `loopOut` are set: fill a semi-transparent rectangle
      spanning the loop region in canvas coordinates (`rgba(100,200,100,0.15)`).
   b. If `loopIn` is set: stroke a green line + "IN" label.
   c. If `loopOut` is set: stroke an orange line + "OUT" label.
   d. If `cueNorm` is set: stroke a yellow line + "CUE" label.
   - Coordinate mapping: `markerX = ((norm * total - start) / win) * cssW`.
4. Pass the new props from `DeckPanel` (which already receives `deck.state` and
   `deck.position`).

**Relevant Context**
- [`src/components/Waveform.tsx`](src/components/Waveform.tsx) — the `draw()` callback,
  specifically the playhead drawing pattern (lines 118–125) and the coordinate
  mapping formula. The same `total`, `start`, `win`, `cssW` values are used for
  all markers.
- [`src/components/DeckPanel.tsx`](src/components/DeckPanel.tsx:63) — the `<Waveform>`
  usage site where new props will be threaded through.
- Screenshot `images/phase4-feature4.png` — shows all three marker types simultaneously.
