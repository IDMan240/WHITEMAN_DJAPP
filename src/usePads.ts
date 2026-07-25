/**
 * usePads.ts — State management for the 8×8 Performance Pad system.
 *
 * Responsibilities:
 *  • Define all 8 banks (metadata + default labels + colors)
 *  • Scan /assets/pads/<bank>/ for audio files via a static manifest
 *  • Load AudioBuffers for each assigned sample
 *  • Save / load pad layouts to/from localStorage
 *  • Provide AI suggestions based on loaded track genre
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadBuffer, stopPad, triggerPad } from './padEngine';
import type { PadPlayMode, PadSlot } from './padEngine';

// ─── Bank definitions ─────────────────────────────────────────────────────────

export interface PadBank {
  id: string;
  label: string;
  color: string;          // RGB accent colour for this bank
  folder: string;         // public URL prefix for auto-loading
  defaultLabels: string[];
}

export const PAD_BANKS: PadBank[] = [
  {
    id: 'musical',     label: 'Musical',     color: '#40c4ff',
    folder: '/assets/pads/musical/',
    defaultLabels: ['Stab 1', 'Stab 2', 'Chord 1', 'Chord 2', 'Lead 1', 'Pad 1', 'Bass 1', 'Arp 1'],
  },
  {
    id: 'drums',       label: 'Drums',       color: '#00e676',
    folder: '/assets/pads/drums/',
    defaultLabels: ['Kick', 'Snare', 'Clap', 'Hi-Hat', 'Open HH', 'Tom', 'Crash', 'Rimshot'],
  },
  {
    id: 'afrobeat',    label: 'Afrobeat',    color: '#ffdd00',
    folder: '/assets/pads/afrobeat/',
    defaultLabels: ['Afro Kick', 'Talk Drum', 'Djembe Lo', 'Djembe Hi', 'Kpanlogo', 'Bell', 'Agogo', 'Shekere'],
  },
  {
    id: 'percussion',  label: 'Percussion',  color: '#ff9100',
    folder: '/assets/pads/percussion/',
    defaultLabels: ['Conga Lo', 'Conga Hi', 'Bongo Lo', 'Bongo Hi', 'Shaker', 'Cowbell', 'Cabasa', 'Woodblock'],
  },
  {
    id: 'fx',          label: 'DJ FX',       color: '#ff4466',
    folder: '/assets/pads/fx/',
    defaultLabels: ['Air Horn', 'Rewind', 'Siren', 'Laser', 'Stutter', 'Scratch', 'Alarm', 'Build Up'],
  },
  {
    id: 'vocals',      label: 'Vocal Drop',  color: '#c084fc',
    folder: '/assets/pads/vocals/',
    defaultLabels: ['Drop 1', 'Drop 2', 'Hype 1', 'Hype 2', 'Say Yeah', 'Crowd', 'MC 1', 'MC 2'],
  },
  {
    id: 'loops',       label: 'Loop',        color: '#3b82d4',
    folder: '/assets/pads/loops/',
    defaultLabels: ['Loop 1', 'Loop 2', 'Loop 3', 'Loop 4', 'Break 1', 'Break 2', 'Fill 1', 'Fill 2'],
  },
  {
    id: 'amapiano',    label: 'Amapiano',    color: '#f472b6',
    folder: '/assets/pads/amapiano/',
    defaultLabels: ['Log Drum', 'Piano Stab', 'Whistle', 'Strings', 'Bass Riff', 'Clap', 'Shaker', 'Vox'],
  },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

const PADS_PER_BANK = 8;
const LS_KEY = 'deckflow_pad_layouts';

function makePadId(bankId: string, index: number) {
  return `${bankId}-${index}`;
}

function buildDefaultSlots(bank: PadBank): PadSlot[] {
  return Array.from({ length: PADS_PER_BANK }, (_, i) => ({
    id: makePadId(bank.id, i),
    label: bank.defaultLabels[i] ?? `Pad ${i + 1}`,
    sample: null,
    volume: 0.85,
    mode: 'oneshot' as PadPlayMode,
    color: bank.color,
    buffer: null,
    loading: false,
    error: null,
  }));
}

function buildInitialState(): Record<string, PadSlot[]> {
  const out: Record<string, PadSlot[]> = {};
  for (const bank of PAD_BANKS) out[bank.id] = buildDefaultSlots(bank);
  return out;
}

// ─── Saved layout schema ──────────────────────────────────────────────────────

interface SavedPad {
  id: string;
  label: string;
  sampleUrl: string | null;
  sampleName: string | null;
  volume: number;
  mode: PadPlayMode;
  color: string;
}

interface SavedLayout {
  name: string;
  ts: number;
  banks: Record<string, SavedPad[]>;
}

// ─── AI suggestion logic ─────────────────────────────────────────────────────

export function suggestBankForGenre(genre: string | undefined): string {
  if (!genre) return 'drums';
  const g = genre.toLowerCase();
  if (g.includes('afro') || g.includes('afrobeat'))        return 'afrobeat';
  if (g.includes('edm') || g.includes('electronic'))       return 'fx';
  if (g.includes('hip') || g.includes('trap'))             return 'drums';
  if (g.includes('house') || g.includes('techno'))         return 'loops';
  if (g.includes('latin') || g.includes('salsa'))          return 'percussion';
  if (g.includes('pop'))                                   return 'vocals';
  if (g.includes('jazz') || g.includes('soul'))            return 'musical';
  return 'drums';
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export interface UsePads {
  banks: PadBank[];
  activeBank: string;
  setActiveBank: (id: string) => void;
  slots: Record<string, PadSlot[]>;
  fire: (bankId: string, padIdx: number) => void;
  stop: (bankId: string, padIdx: number) => void;
  assignSample: (bankId: string, padIdx: number, file: File) => Promise<void>;
  assignSampleUrl: (bankId: string, padIdx: number, url: string, name: string) => Promise<void>;
  renamepad: (bankId: string, padIdx: number, label: string) => void;
  setVolume: (bankId: string, padIdx: number, vol: number) => void;
  setMode: (bankId: string, padIdx: number, mode: PadPlayMode) => void;
  setColor: (bankId: string, padIdx: number, color: string) => void;
  clearPad: (bankId: string, padIdx: number) => void;
  saveLayout: (name: string) => void;
  loadLayout: (name: string) => Promise<void>;
  deleteLayout: (name: string) => void;
  savedLayouts: string[];
  aiSuggestedBank: string | null;
  /** Trigger AI suggestion based on current track genre */
  suggestBank: (genre: string | undefined) => void;
}

export function usePads(): UsePads {
  const [activeBank, setActiveBank] = useState<string>('drums');
  const [slots, setSlots] = useState<Record<string, PadSlot[]>>(buildInitialState);
  const [savedLayouts, setSavedLayouts] = useState<string[]>([]);
  const [aiSuggestedBank, setAiSuggestedBank] = useState<string | null>(null);

  // Track currently-looping pads to allow toggle-off
  const loopingRef = useRef<Set<string>>(new Set());

  // Load saved layout names from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const all: Record<string, SavedLayout> = JSON.parse(raw);
        setSavedLayouts(Object.keys(all));
      }
    } catch { /* ignore */ }
  }, []);

  // ── Auto-scan: load audio files from /assets/pads/<bank>/ ────────────────
  // We use a Vite glob import for all pad assets; this is resolved at build
  // time and creates a map of url → module. At runtime we iterate and assign.
  useEffect(() => {
    // Vite's import.meta.glob for static assets (eager)
    // This produces: { '/assets/pads/drums/kick.wav': '/assets/pads/drums/kick.wav', … }
    let alive = true;

    (async () => {
      for (const bank of PAD_BANKS) {
        // We only auto-load if the folder manifest is reachable.
        // Since Vite cannot scan at runtime, we attempt to fetch a
        // generated manifest file if available, otherwise skip auto-load.
        // Users drop files in the folder; the dev server serves them.
        // For production, a manifest.json can be generated by a build script.
        try {
          const res = await fetch(`${bank.folder}manifest.json`);
          if (!res.ok) continue;
          const files: string[] = await res.json();
          if (!alive) return;
          setSlots((prev) => {
            const bankSlots = [...prev[bank.id]];
            files.slice(0, PADS_PER_BANK).forEach((filename, i) => {
              const url = `${bank.folder}${filename}`;
              const name = filename.replace(/\.[^.]+$/, '');
              bankSlots[i] = {
                ...bankSlots[i],
                label: bankSlots[i].label === bank.defaultLabels[i] ? name : bankSlots[i].label,
                sample: { name, url },
                loading: true,
              };
            });
            return { ...prev, [bank.id]: bankSlots };
          });
          // Now load buffers
          for (let i = 0; i < Math.min(files.length, PADS_PER_BANK); i++) {
            const url = `${bank.folder}${files[i]}`;
            const buf = await loadBuffer(url);
            if (!alive) return;
            setSlots((prev) => {
              const bs = [...prev[bank.id]];
              bs[i] = { ...bs[i], buffer: buf, loading: false, error: buf ? null : 'Failed to load' };
              return { ...prev, [bank.id]: bs };
            });
          }
        } catch { /* no manifest — pads work with synth fallback */ }
      }
    })();

    return () => { alive = false; };
  }, []);

  // ── fire ──────────────────────────────────────────────────────────────────
  const fire = useCallback((bankId: string, padIdx: number) => {
    const slot = slots[bankId]?.[padIdx];
    if (!slot) return;
    if (slot.mode === 'loop') {
      const padId = makePadId(bankId, padIdx);
      if (loopingRef.current.has(padId)) {
        stopPad(padId);
        loopingRef.current.delete(padId);
      } else {
        triggerPad(slot);
        loopingRef.current.add(padId);
      }
    } else {
      triggerPad(slot);
    }
  }, [slots]);

  // ── stop ──────────────────────────────────────────────────────────────────
  const stop = useCallback((bankId: string, padIdx: number) => {
    const padId = makePadId(bankId, padIdx);
    stopPad(padId);
    loopingRef.current.delete(padId);
  }, []);

  // ── assignSample (from File) ──────────────────────────────────────────────
  const assignSample = useCallback(async (bankId: string, padIdx: number, file: File) => {
    const url = URL.createObjectURL(file);
    const name = file.name.replace(/\.[^.]+$/, '');
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], sample: { name, url }, loading: true, error: null };
      return { ...prev, [bankId]: bs };
    });
    const buf = await loadBuffer(url);
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], buffer: buf, loading: false, label: bs[padIdx].label === prev[bankId][padIdx].label ? name : bs[padIdx].label, error: buf ? null : 'Could not decode audio' };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── assignSampleUrl ───────────────────────────────────────────────────────
  const assignSampleUrl = useCallback(async (bankId: string, padIdx: number, url: string, name: string) => {
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], sample: { name, url }, loading: true, error: null };
      return { ...prev, [bankId]: bs };
    });
    const buf = await loadBuffer(url);
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], buffer: buf, loading: false, error: buf ? null : 'Could not decode audio' };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── renamepad ─────────────────────────────────────────────────────────────
  const renamepad = useCallback((bankId: string, padIdx: number, label: string) => {
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], label };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── setVolume ─────────────────────────────────────────────────────────────
  const setVolume = useCallback((bankId: string, padIdx: number, vol: number) => {
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], volume: vol };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── setMode ───────────────────────────────────────────────────────────────
  const setMode = useCallback((bankId: string, padIdx: number, mode: PadPlayMode) => {
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], mode };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── setColor ──────────────────────────────────────────────────────────────
  const setColor = useCallback((bankId: string, padIdx: number, color: string) => {
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = { ...bs[padIdx], color };
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── clearPad ──────────────────────────────────────────────────────────────
  const clearPad = useCallback((bankId: string, padIdx: number) => {
    const bank = PAD_BANKS.find((b) => b.id === bankId);
    if (!bank) return;
    setSlots((prev) => {
      const bs = [...prev[bankId]];
      bs[padIdx] = buildDefaultSlots(bank)[padIdx];
      return { ...prev, [bankId]: bs };
    });
  }, []);

  // ── saveLayout ────────────────────────────────────────────────────────────
  const saveLayout = useCallback((name: string) => {
    const all: Record<string, SavedLayout> = (() => {
      try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '{}'); } catch { return {}; }
    })();
    const banks: Record<string, SavedPad[]> = {};
    for (const bank of PAD_BANKS) {
      banks[bank.id] = slots[bank.id].map((s) => ({
        id: s.id, label: s.label,
        sampleUrl: s.sample?.url ?? null,
        sampleName: s.sample?.name ?? null,
        volume: s.volume, mode: s.mode, color: s.color,
      }));
    }
    all[name] = { name, ts: Date.now(), banks };
    localStorage.setItem(LS_KEY, JSON.stringify(all));
    setSavedLayouts(Object.keys(all));
  }, [slots]);

  // ── loadLayout ────────────────────────────────────────────────────────────
  const loadLayout = useCallback(async (name: string) => {
    try {
      const all: Record<string, SavedLayout> = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}');
      const layout = all[name];
      if (!layout) return;
      const next = buildInitialState();
      for (const bank of PAD_BANKS) {
        const saved = layout.banks[bank.id];
        if (!saved) continue;
        for (let i = 0; i < PADS_PER_BANK; i++) {
          const sp = saved[i];
          if (!sp) continue;
          next[bank.id][i] = {
            ...next[bank.id][i],
            label: sp.label, volume: sp.volume,
            mode: sp.mode, color: sp.color,
            sample: sp.sampleUrl ? { url: sp.sampleUrl, name: sp.sampleName ?? sp.label } : null,
          };
        }
      }
      setSlots(next);
      // Re-load buffers for any samples that have URLs
      for (const bank of PAD_BANKS) {
        for (let i = 0; i < PADS_PER_BANK; i++) {
          const s = next[bank.id][i].sample;
          if (!s) continue;
          setSlots((prev) => {
            const bs = [...prev[bank.id]];
            bs[i] = { ...bs[i], loading: true };
            return { ...prev, [bank.id]: bs };
          });
          const buf = await loadBuffer(s.url);
          setSlots((prev) => {
            const bs = [...prev[bank.id]];
            bs[i] = { ...bs[i], buffer: buf, loading: false };
            return { ...prev, [bank.id]: bs };
          });
        }
      }
    } catch { /* ignore corrupt data */ }
  }, []);

  // ── deleteLayout ──────────────────────────────────────────────────────────
  const deleteLayout = useCallback((name: string) => {
    try {
      const all: Record<string, SavedLayout> = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}');
      delete all[name];
      localStorage.setItem(LS_KEY, JSON.stringify(all));
      setSavedLayouts(Object.keys(all));
    } catch { /* ignore */ }
  }, []);

  // ── AI suggest ────────────────────────────────────────────────────────────
  const suggestBank = useCallback((genre: string | undefined) => {
    const suggested = suggestBankForGenre(genre);
    setAiSuggestedBank(suggested);
    setActiveBank(suggested);
  }, []);

  return {
    banks: PAD_BANKS,
    activeBank,
    setActiveBank,
    slots,
    fire,
    stop,
    assignSample,
    assignSampleUrl,
    renamepad,
    setVolume,
    setMode,
    setColor,
    clearPad,
    saveLayout,
    loadLayout,
    deleteLayout,
    savedLayouts,
    aiSuggestedBank,
    suggestBank,
  };
}
