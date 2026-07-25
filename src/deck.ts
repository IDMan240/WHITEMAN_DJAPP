// deck.ts — the deck's audio graph and state shape.

import { el, type NodeRepr_t } from '@elemaudio/core';
import type { TrackData } from './track';

export interface DeckState {
  id: string;
  track: TrackData | null;
  playing: boolean;
  baseNorm: number;
  seekGen: number;
  tempo: number;
  volume: number;
  eqLow: number;
  eqMid: number;
  eqHigh: number;
  filterCutoff: number;
  cueNorm: number | null;
  loopIn: number | null;
  loopOut: number | null;
  looping: boolean;
  bpm: number | null;
  beatPhase: number;
  hotCues: (number | null)[];
  albumArt: string | null;
}

export function initialDeckState(id: string): DeckState {
  return {
    id,
    track: null,
    playing: false,
    baseNorm: 0,
    seekGen: 0,
    tempo: 1,
    volume: 1,
    eqLow: 0,
    eqMid: 0,
    eqHigh: 0,
    filterCutoff: 0,
    cueNorm: null,
    loopIn: null,
    loopOut: null,
    looping: false,
    bpm: null,
    beatPhase: 0,
    hotCues: [null, null, null, null, null, null, null, null],
    albumArt: null,
  };
}

export interface DeckSignal {
  left: NodeRepr_t;
  right: NodeRepr_t;
}

export const POS_EVENT_SUFFIX = '_pos';
export const METER_EVENT_SUFFIX = '_meter';

export function filterCutoffs(cutoff: number): { lpf: number; hpf: number } {
  const lpf = cutoff < 0 ? 20000 * Math.pow(100 / 20000, Math.abs(cutoff)) : 20000;
  const hpf = cutoff > 0 ? 20 * Math.pow(10000 / 20, cutoff) : 20;
  return { lpf, hpf };
}

function channelChain(sig: NodeRepr_t, s: DeckState): NodeRepr_t {
  const id = s.id;
  const fc = filterCutoffs(s.filterCutoff);

  let x = el.lowshelf(
    el.const({ value: 200 }),
    el.const({ value: 0.707 }),
    el.const({ key: `${id}_eqLow`, value: s.eqLow }),
    sig,
  );
  x = el.peak(
    el.const({ value: 1000 }),
    el.const({ value: 0.707 }),
    el.const({ key: `${id}_eqMid`, value: s.eqMid }),
    x,
  );
  x = el.highshelf(
    el.const({ value: 5000 }),
    el.const({ value: 0.707 }),
    el.const({ key: `${id}_eqHigh`, value: s.eqHigh }),
    x,
  );
  x = el.lowpass(
    el.smooth(el.tau2pole(0.02), el.const({ key: `${id}_lpf`, value: fc.lpf })),
    el.const({ value: 1.2 }),
    x,
  );
  x = el.highpass(
    el.smooth(el.tau2pole(0.02), el.const({ key: `${id}_hpf`, value: fc.hpf })),
    el.const({ value: 1.2 }),
    x,
  );
  return el.mul(x, el.const({ key: `${id}_vol`, value: s.volume }));
}

export function buildDeckSignal(s: DeckState): DeckSignal | null {
  if (!s.track) return null;

  const { pathL, pathR, totalFrames } = s.track;
  const incPerSample = s.tempo / Math.max(1, totalFrames - 1);

  const inc = el.const({ key: `${s.id}_inc`, value: s.playing ? incPerSample : 0 });
  const base = el.const({ key: `${s.id}_base`, value: s.baseNorm });
  // Include seekGen in the key of the reset trigger so its hash changes on every
  // load/seek/cue-jump.  Because el.accum has no key prop of its own, its node hash
  // is derived from its children's hashes.  When the reset child's key changes, the
  // accum's hash changes too, and Elementary instantiates a brand-new accumulator
  // node that starts at 0 — so rawPosition = baseNorm + 0 = baseNorm immediately
  // after load.  Without this, seekGen increments 1→2→3 (all nonzero); the
  // stable-keyed accum never gets a rising edge, never resets, and the second track
  // plays from the old position instead of the beginning.
  const seekReset = el.const({ key: `${s.id}_seekReset_${s.seekGen}`, value: 0 });
  const rawPosition = el.add(base, el.accum(inc, seekReset));

  let position: NodeRepr_t;
  if (s.looping && s.loopIn !== null && s.loopOut !== null) {
    const loopInNode = el.const({ key: `${s.id}_loopIn`, value: s.loopIn });
    const lenNode = el.const({ key: `${s.id}_loopLen`, value: s.loopOut - s.loopIn });
    const offset = el.sub(rawPosition, loopInNode);
    const wrapped = el.sub(offset, el.mul(lenNode, el.floor(el.div(offset, lenNode))));
    position = el.add(loopInNode, wrapped);
  } else {
    position = rawPosition;
  }

  // Include seekGen in the table key so Elementary creates a fresh table node
  // whenever a new track is loaded — prevents it from reusing the old VFS buffer.
  const leftRaw = el.table({ key: `${s.id}_tblL_${s.seekGen}`, path: pathL }, position);
  const rightRaw = el.table({ key: `${s.id}_tblR_${s.seekGen}`, path: pathR }, position);

  let left = channelChain(leftRaw, s);
  const right = channelChain(rightRaw, s);

  left = el.meter({ key: `${s.id}_metertap`, name: `${s.id}${METER_EVENT_SUFFIX}` }, left);

  const posTap = el.snapshot(
    { key: `${s.id}_postap`, name: `${s.id}${POS_EVENT_SUFFIX}` },
    el.metro({ key: `${s.id}_posmetro`, interval: 33 }),
    position,
  );
  left = el.add(left, el.mul(el.const({ value: 0 }), posTap));

  return { left, right };
}
