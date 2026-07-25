// useLibrary — in-memory session track library.
//
// Holds a list of File objects the user has added (via the library drop zone or file
// picker). Files survive for the session but are not persisted (no IndexedDB). Each
// entry gets a stable numeric id so React list keys remain stable across adds/removes.

import { useCallback, useState } from 'react';

export type TrackMood    = 'Happy' | 'Chill' | 'Party' | 'Romantic' | 'Unknown';
export type TrackEnergy  = 'Low' | 'Medium' | 'High' | 'Unknown';
export type EventType    = 'Club' | 'Wedding' | 'Lounge' | 'Festival' | 'Unknown';

export interface LibraryEntry {
  id: number;
  file: File;
  bpm?: number;         // filled in after BPM analysis
  genre?: string;       // e.g. "Afrobeats", "House", "Hip-Hop"
  mood?: TrackMood;
  energy?: TrackEnergy;
  playCount: number;    // times loaded onto a deck this session
  // ── Audio-signal metadata (filled by worker after analysis) ──────
  loudnessDb?: number;   // dBFS, e.g. -8
  beatStrength?: number; // 0–1
  spectralGenre?: string; // genre hint from spectral analysis
  introbars?: number;    // estimated intro length in bars
  outrobars?: number;    // estimated outro length in bars
  // ── ID3 tag metadata ─────────────────────────────────────────────
  title?: string;
  artist?: string;
  durationSec?: number;
}

let nextId = 1;

export interface UseLibrary {
  entries: LibraryEntry[];
  addFiles: (files: FileList | File[]) => void;
  remove: (id: number) => void;
  setBpm: (id: number, bpm: number) => void;
  setMeta: (id: number, meta: Partial<Pick<LibraryEntry, 'genre' | 'mood' | 'energy'>>) => void;
  setAudioMeta: (id: number, meta: Partial<Pick<LibraryEntry,
    'loudnessDb' | 'beatStrength' | 'spectralGenre' | 'introbars' | 'outrobars' |
    'title' | 'artist' | 'durationSec'>>) => void;
  incrementPlayCount: (id: number) => void;
}

export function useLibrary(): UseLibrary {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const newEntries: LibraryEntry[] = Array.from(files).map((file) => ({
      id: nextId++,
      file,
      playCount: 0,
      // Infer genre/mood/energy from filename heuristics on first add
      ...inferMetaFromFilename(file.name),
    }));
    setEntries((prev) => [...prev, ...newEntries]);
  }, []);

  const remove = useCallback((id: number) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const setBpm = useCallback((id: number, bpm: number) => {
    setEntries((prev) => prev.map((e) => e.id === id ? { ...e, bpm } : e));
  }, []);

  const setMeta = useCallback((id: number, meta: Partial<Pick<LibraryEntry, 'genre' | 'mood' | 'energy'>>) => {
    setEntries((prev) => prev.map((e) => e.id === id ? { ...e, ...meta } : e));
  }, []);

  const setAudioMeta = useCallback((id: number, meta: Partial<Pick<LibraryEntry,
    'loudnessDb' | 'beatStrength' | 'spectralGenre' | 'introbars' | 'outrobars' |
    'title' | 'artist' | 'durationSec'>>) => {
    setEntries((prev) => prev.map((e) => e.id === id ? { ...e, ...meta } : e));
  }, []);

  const incrementPlayCount = useCallback((id: number) => {
    setEntries((prev) => prev.map((e) => e.id === id ? { ...e, playCount: e.playCount + 1 } : e));
  }, []);

  return { entries, addFiles, remove, setBpm, setMeta, setAudioMeta, incrementPlayCount };
}

// ── Heuristic metadata inference from filename ───────────────────────────────
// Detects common genre/mood/energy keywords so new tracks get a sensible default.
function inferMetaFromFilename(name: string): Partial<Pick<LibraryEntry, 'genre' | 'mood' | 'energy'>> {
  const n = name.toLowerCase();

  let genre: string | undefined;
  if (/afro|afrobeats?|burna|wizkid|asake|rema|ayra|fireboy|davido|olamide/.test(n)) genre = 'Afrobeats';
  else if (/house|techno|edm|club|rave|electronic/.test(n)) genre = 'House';
  else if (/hip.?hop|rap|trap|drill/.test(n)) genre = 'Hip-Hop';
  else if (/jazz|blues|soul|rnb|r&b/.test(n)) genre = 'R&B/Soul';
  else if (/pop|chart|hit/.test(n)) genre = 'Pop';
  else if (/reggae|dancehall|ska/.test(n)) genre = 'Reggae';
  else if (/latin|salsa|bachata|cumbia/.test(n)) genre = 'Latin';
  else if (/rock|punk|metal|indie/.test(n)) genre = 'Rock';
  else if (/country|folk|acoustic/.test(n)) genre = 'Country/Folk';

  let mood: TrackMood | undefined;
  if (/chill|calm|relax|slow|lofi|lo.fi/.test(n)) mood = 'Chill';
  else if (/party|wild|hype|turn.?up|banger/.test(n)) mood = 'Party';
  else if (/love|romantic|wedding|slow jam|tender/.test(n)) mood = 'Romantic';
  else if (/happy|feel.?good|joy|vibe/.test(n)) mood = 'Happy';

  let energy: TrackEnergy | undefined;
  if (/intro|outro|ambient|soft|slow/.test(n)) energy = 'Low';
  else if (/banger|hard|hype|anthem|peak|room/.test(n)) energy = 'High';

  return { genre, mood, energy };
}
