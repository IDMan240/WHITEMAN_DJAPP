// useDeck — React state + transport for a single deck.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { getRuntime } from './audio';
import { loadTrackToVFS } from './track';
import { analyseBpm } from './bpm';

async function extractAlbumArt(file: File): Promise<string | null> {
  try {
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) return null;
    const size =
      ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) |
      ((u8[8] & 0x7f) << 7)  |  (u8[9] & 0x7f);
    let i = 10;
    const end = 10 + size;
    while (i < end - 10) {
      const frameId = String.fromCharCode(u8[i], u8[i+1], u8[i+2], u8[i+3]);
      const frameSize = (u8[i+4] << 24) | (u8[i+5] << 16) | (u8[i+6] << 8) | u8[i+7];
      i += 10;
      if (frameId === 'APIC' && frameSize > 0) {
        let j = i + 1;
        while (j < i + frameSize && u8[j] !== 0) j++;
        j++;
        j++;
        while (j < i + frameSize && u8[j] !== 0) j++;
        j++;
        const imgData = u8.slice(j, i + frameSize);
        const mime = imgData[0] === 0xff && imgData[1] === 0xd8 ? 'image/jpeg'
          : imgData[0] === 0x89 ? 'image/png' : 'image/jpeg';
        const b64 = btoa(Array.from(imgData).map(b => String.fromCharCode(b)).join(''));
        return `data:${mime};base64,${b64}`;
      }
      if (frameSize <= 0) break;
      i += frameSize;
    }
    return null;
  } catch {
    return null;
  }
}

import {
  DeckState,
  initialDeckState,
  METER_EVENT_SUFFIX,
  POS_EVENT_SUFFIX,
} from './deck';

type EqBand = 'eqLow' | 'eqMid' | 'eqHigh';

type Action =
  | { type: 'LOAD'; track: DeckState['track'] }
  | { type: 'PLAY' }
  | { type: 'PAUSE' }
  | { type: 'SEEK'; norm: number }
  | { type: 'END' }
  | { type: 'SET_VOLUME'; value: number }
  | { type: 'SET_EQ'; band: EqBand; value: number }
  | { type: 'SET_FILTER'; value: number }
  | { type: 'SET_TEMPO'; value: number }
  | { type: 'SET_CUE'; norm: number }
  | { type: 'JUMP_CUE' }
  | { type: 'SET_LOOP_IN'; norm: number }
  | { type: 'SET_LOOP_OUT'; norm: number }
  | { type: 'TOGGLE_LOOP'; currentPos: number }
  | { type: 'SET_BPM'; bpm: number; beatPhase: number }
  | { type: 'SET_HOT_CUE'; index: number; norm: number }
  | { type: 'JUMP_HOT_CUE'; index: number }
  | { type: 'CLEAR_HOT_CUE'; index: number }
  | { type: 'SET_ALBUM_ART'; dataUrl: string | null };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function reducer(s: DeckState, a: Action): DeckState {
  switch (a.type) {
    case 'LOAD':
      return {
        ...s,
        track: a.track,
        playing: false,
        baseNorm: 0,
        seekGen: s.seekGen + 1,
        tempo: 1,
        cueNorm: null,
        loopIn: null,
        loopOut: null,
        looping: false,
        bpm: null,
        beatPhase: 0,
        hotCues: [null, null, null, null, null, null, null, null],
        albumArt: null,
      };
    case 'PLAY':      return s.track ? { ...s, playing: true } : s;
    case 'PAUSE':     return { ...s, playing: false };
    case 'SEEK':      return s.track ? { ...s, baseNorm: clamp01(a.norm), seekGen: s.seekGen + 1 } : s;
    case 'END':       return { ...s, playing: false, baseNorm: 0, seekGen: s.seekGen + 1 };
    case 'SET_VOLUME':  return { ...s, volume: clamp01(a.value) };
    case 'SET_EQ':      return { ...s, [a.band]: a.value };
    case 'SET_FILTER':  return { ...s, filterCutoff: Math.max(-1, Math.min(1, a.value)) };
    case 'SET_TEMPO':   return { ...s, tempo: Math.max(0.5, Math.min(2.0, a.value)) };
    case 'SET_CUE':     return { ...s, cueNorm: clamp01(a.norm) };
    case 'JUMP_CUE':
      if (s.cueNorm === null) return s;
      return { ...s, baseNorm: s.cueNorm, seekGen: s.seekGen + 1 };
    case 'SET_LOOP_IN':  return { ...s, loopIn: clamp01(a.norm) };
    case 'SET_LOOP_OUT': return { ...s, loopOut: clamp01(a.norm) };
    case 'TOGGLE_LOOP': {
      if (s.looping) return { ...s, looping: false, baseNorm: clamp01(a.currentPos), seekGen: s.seekGen + 1 };
      return { ...s, looping: true };
    }
    case 'SET_BPM':    return { ...s, bpm: a.bpm, beatPhase: a.beatPhase };
    case 'SET_HOT_CUE': {
      const hc = [...s.hotCues]; hc[a.index] = clamp01(a.norm);
      return { ...s, hotCues: hc };
    }
    case 'JUMP_HOT_CUE': {
      const target = s.hotCues[a.index];
      if (target === null) return s;
      return { ...s, baseNorm: target, seekGen: s.seekGen + 1 };
    }
    case 'CLEAR_HOT_CUE': {
      const hc = [...s.hotCues]; hc[a.index] = null;
      return { ...s, hotCues: hc };
    }
    case 'SET_ALBUM_ART': return { ...s, albumArt: a.dataUrl };
    default: return s;
  }
}

export interface UseDeck {
  state: DeckState;
  position: number;
  level: number;
  load: (file: File) => Promise<void>;
  togglePlay: () => void;
  seek: (norm: number) => void;
  setVolume: (value: number) => void;
  setEq: (band: EqBand, value: number) => void;
  setFilter: (value: number) => void;
  setTempo: (value: number) => void;
  setCue: (norm: number) => void;
  jumpCue: () => void;
  setLoopIn: (norm: number) => void;
  setLoopOut: (norm: number) => void;
  toggleLoop: (currentPos: number) => void;
  tap: () => void;
  sync: (targetBpm: number) => void;
  setHotCue: (index: number, norm: number) => void;
  jumpHotCue: (index: number) => void;
  clearHotCue: (index: number) => void;
}

export function useDeck(id: string, audioReady: boolean): UseDeck {
  const [state, dispatch] = useReducer(reducer, id, initialDeckState);
  const [position, setPosition] = useState(0);
  const [level, setLevel] = useState(0);

  const playingRef = useRef(state.playing);
  playingRef.current = state.playing;

  const loadGenRef = useRef(0);
  const tapTimesRef = useRef<number[]>([]);

  useEffect(() => {
    if (!audioReady) return;
    const rt = getRuntime();
    if (!rt) return;

    const posSource = `${id}${POS_EVENT_SUFFIX}`;
    const meterSource = `${id}${METER_EVENT_SUFFIX}`;

    const onSnapshot = (e: { source?: string; data: number }) => {
      if (e.source !== posSource) return;
      const p = clamp01(e.data);
      setPosition(p);
      if (p >= 0.9999 && playingRef.current) dispatch({ type: 'END' });
    };

    const onMeter = (e: { source?: string; min: number; max: number }) => {
      if (e.source !== meterSource) return;
      setLevel(clamp01(Math.max(Math.abs(e.min), Math.abs(e.max))));
    };

    rt.core.on('snapshot', onSnapshot);
    rt.core.on('meter', onMeter);
    return () => {
      rt.core.off('snapshot', onSnapshot);
      rt.core.off('meter', onMeter);
    };
  }, [id, audioReady]);

  const load = useCallback(async (file: File) => {
    const rt = getRuntime();
    if (!rt) return;

    // Stamp a generation number BEFORE the async decode begins.
    // If the user loads another track before this one finishes decoding,
    // loadGenRef.current will have advanced, and we discard the stale result
    // so it can never overwrite the newer track's data.
    const gen = ++loadGenRef.current;

    // Stop this deck immediately so the audio graph stops reading the old
    // buffer before the async VFS write replaces it with new audio data.
    // Only this deck is touched — the other deck is never affected.
    dispatch({ type: 'PAUSE' });
    setPosition(0);

    // Decode the file and write both channels into the Elementary VFS.
    // Pass gen as the loadId so the VFS path is unique to this specific load —
    // e.g. "A:L:3". This guarantees the el.table node in the audio graph always
    // references exactly the buffer written by this load, never a stale one.
    const track = await loadTrackToVFS(rt, id, file, gen);

    // If a newer load started while we were decoding, discard this result.
    // Without this guard, a slow-decoding Song A could overwrite a faster Song B,
    // making the deck play the wrong track after the user already loaded Song B.
    if (gen !== loadGenRef.current) return;

    dispatch({ type: 'LOAD', track });

    // Album art extraction is independent — fire and forget
    extractAlbumArt(file).then((dataUrl: string | null) => {
      // Only apply if this load is still the current one
      if (gen === loadGenRef.current) dispatch({ type: 'SET_ALBUM_ART', dataUrl });
    });

    // BPM analysis: reuse the mono PCM decoded above — no second decode needed
    analyseBpm(track.mono, track.sampleRate, gen, (result, resultGen) => {
      if (resultGen !== loadGenRef.current) return;
      dispatch({ type: 'SET_BPM', bpm: result.bpm, beatPhase: result.beatPhase });
    });
  }, [id]);

  const togglePlay = useCallback(() => {
    dispatch(playingRef.current ? { type: 'PAUSE' } : { type: 'PLAY' });
  }, []);

  const seek = useCallback((norm: number) => {
    setPosition(clamp01(norm));
    dispatch({ type: 'SEEK', norm });
  }, []);

  const setVolume   = useCallback((value: number) => dispatch({ type: 'SET_VOLUME', value }), []);
  const setEq       = useCallback((band: EqBand, value: number) => dispatch({ type: 'SET_EQ', band, value }), []);
  const setFilter   = useCallback((value: number) => dispatch({ type: 'SET_FILTER', value }), []);
  const setTempo    = useCallback((value: number) => dispatch({ type: 'SET_TEMPO', value }), []);
  const setCue      = useCallback((norm: number)  => dispatch({ type: 'SET_CUE', norm }), []);
  const jumpCue     = useCallback(() => dispatch({ type: 'JUMP_CUE' }), []);
  const setLoopIn   = useCallback((norm: number)  => dispatch({ type: 'SET_LOOP_IN', norm }), []);
  const setLoopOut  = useCallback((norm: number)  => dispatch({ type: 'SET_LOOP_OUT', norm }), []);
  const toggleLoop  = useCallback((currentPos: number) => dispatch({ type: 'TOGGLE_LOOP', currentPos }), []);

  const tap = useCallback(() => {
    const now = performance.now();
    const taps = tapTimesRef.current;
    if (taps.length > 0 && now - taps[taps.length - 1] > 3000) tapTimesRef.current = [];
    tapTimesRef.current = [...tapTimesRef.current.slice(-7), now];
    if (tapTimesRef.current.length < 2) return;
    const intervals = tapTimesRef.current.slice(1).map((t, i) => t - tapTimesRef.current[i]);
    intervals.sort((a, b) => a - b);
    const median = intervals[Math.floor(intervals.length / 2)];
    const bpm = Math.round((60000 / median) * 10) / 10;
    const clamped = Math.max(0.5, Math.min(2.0, bpm / (state.bpm ?? bpm)));
    dispatch({ type: 'SET_TEMPO', value: clamped });
  }, [state.bpm]);

  const sync = useCallback((targetBpm: number) => {
    if (!state.bpm) return;
    dispatch({ type: 'SET_TEMPO', value: Math.max(0.5, Math.min(2.0, targetBpm / state.bpm)) });
  }, [state.bpm]);

  const setHotCue   = useCallback((index: number, norm: number) => dispatch({ type: 'SET_HOT_CUE', index, norm }), []);
  const jumpHotCue  = useCallback((index: number) => dispatch({ type: 'JUMP_HOT_CUE', index }), []);
  const clearHotCue = useCallback((index: number) => dispatch({ type: 'CLEAR_HOT_CUE', index }), []);

  return {
    state, position, level, load, togglePlay, seek,
    setVolume, setEq, setFilter,
    setTempo, setCue, jumpCue, setLoopIn, setLoopOut, toggleLoop,
    tap, sync,
    setHotCue, jumpHotCue, clearHotCue,
  };
}
