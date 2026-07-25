// Library — session track library panel.
//
// Users can drag audio files onto the drop zone or use the file picker to add tracks.
// Each entry shows the filename and two load buttons (→ A, → B). Clicking a load button
// calls the deck's load function directly. Dragging a row onto a DeckPanel also loads it.
//
// All state is in-memory (useLibrary). No persistence.

import { useEffect, useRef, useState } from 'react';
import type { UseLibrary, LibraryEntry } from '../useLibrary';
import type { UseDeck } from '../useDeck';
import { analyseBpm } from '../bpm';

// ── Lightweight ID3v2 tag reader ──────────────────────────────────────────────
function readId3Tags(u8: Uint8Array): { title?: string; artist?: string } {
  const tags: { title?: string; artist?: string } = {};
  if (u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) return tags;

  const tagSize =
    ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) |
    ((u8[8] & 0x7f) << 7)  |  (u8[9] & 0x7f);
  const end = 10 + tagSize;
  let i = 10;
  const dec = new TextDecoder('utf-8');

  while (i < end - 10) {
    const frameId = String.fromCharCode(u8[i], u8[i+1], u8[i+2], u8[i+3]);
    const frameSize = (u8[i+4] << 24) | (u8[i+5] << 16) | (u8[i+6] << 8) | u8[i+7];
    i += 10;
    if (frameSize <= 0) break;

    if (frameId === 'TIT2' || frameId === 'TPE1') {
      const encoding = u8[i];
      const raw = u8.slice(i + 1, i + frameSize);
      let text = '';
      if (encoding === 1 || encoding === 2) {
        const startOffset = (raw[0] === 0xff && raw[1] === 0xfe) || (raw[0] === 0xfe && raw[1] === 0xff) ? 2 : 0;
        text = new TextDecoder('utf-16le').decode(raw.slice(startOffset)).replace(/\0/g, '').trim();
      } else {
        text = dec.decode(raw).replace(/\0/g, '').trim();
      }
      if (frameId === 'TIT2') tags.title  = text || undefined;
      if (frameId === 'TPE1') tags.artist = text || undefined;
    }

    i += frameSize;
  }
  return tags;
}

// ── Shared AudioContext for library background analysis ───────────────────────
let libAudioCtx: AudioContext | null = null;
function getLibAudioCtx(): AudioContext {
  if (!libAudioCtx || libAudioCtx.state === 'closed') {
    libAudioCtx = new AudioContext();
  }
  return libAudioCtx;
}

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Genre color lookup for visual badges
function genreColor(genre?: string): string {
  if (!genre) return 'rgba(255,255,255,.06)';
  const g = genre.toLowerCase();
  if (g.includes('house') || g.includes('techno') || g.includes('edm')) return 'rgba(0,184,255,0.15)';
  if (g.includes('hip') || g.includes('rap') || g.includes('trap')) return 'rgba(255,145,0,0.15)';
  if (g.includes('afro')) return 'rgba(0,230,118,0.15)';
  if (g.includes('r&b') || g.includes('soul') || g.includes('jazz')) return 'rgba(192,132,252,0.15)';
  if (g.includes('pop')) return 'rgba(255,192,0,0.15)';
  if (g.includes('rock') || g.includes('metal')) return 'rgba(255,68,68,0.15)';
  return 'rgba(255,255,255,.08)';
}

interface Props {
  library: UseLibrary;
  deckA: UseDeck;
  deckB: UseDeck;
  ensureAudio: () => Promise<void>;
}

let libAnalysisGen = 0;

type SortKey = 'none' | 'title' | 'bpm' | 'genre' | 'duration';
type SortDir = 'asc' | 'desc';

export default function Library({ library, deckA, deckB, ensureAudio }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('none');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadEntry = async (entry: LibraryEntry, deck: UseDeck) => {
    await ensureAudio();
    await deck.load(entry.file);
  };

  const analyseEntry = async (id: number, file: File) => {
    const gen = ++libAnalysisGen;

    const arrayBuffer = await file.arrayBuffer();
    const u8 = new Uint8Array(arrayBuffer);
    const tags = readId3Tags(u8);

    const ctx = getLibAudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const durationSec = audioBuffer.duration;
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
    const mono = new Float32Array(ch0.length);
    for (let i = 0; i < mono.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;

    library.setAudioMeta(id, {
      title: tags.title,
      artist: tags.artist,
      durationSec,
    });

    analyseBpm(mono, audioBuffer.sampleRate, gen, (result) => {
      library.setBpm(id, result.bpm);
      library.setAudioMeta(id, {
        loudnessDb:   result.loudnessDb,
        beatStrength: result.beatStrength,
        introbars:    result.introbars,
        outrobars:    result.outrobars,
        ...(result.spectralGenre !== 'Unknown' && { spectralGenre: result.spectralGenre }),
      });
    });
  };

  const addAndAnalyse = (files: FileList | File[]) => {
    library.addFiles(Array.from(files));
  };

  useEffect(() => {
    library.entries.forEach((entry) => {
      if (entry.bpm === undefined) analyseEntry(entry.id, entry.file);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.entries]);

  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragOver(true); };
  const onDragLeave = () => setDragOver(false);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) addAndAnalyse(Array.from(e.dataTransfer.files));
  };

  const onRowDragStart = (e: React.DragEvent, id: number) => {
    e.dataTransfer.setData('text/x-deckflow-library-id', String(id));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
  };

  const sortArrow = (key: SortKey) => sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';

  const filteredEntries = library.entries
    .filter((e) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        e.file.name.toLowerCase().includes(q) ||
        (e.title?.toLowerCase().includes(q) ?? false) ||
        (e.artist?.toLowerCase().includes(q) ?? false) ||
        (e.genre?.toLowerCase().includes(q) ?? false)
      );
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'title') {
        cmp = (a.title ?? a.file.name).localeCompare(b.title ?? b.file.name);
      } else if (sortKey === 'bpm') {
        cmp = (a.bpm ?? 0) - (b.bpm ?? 0);
      } else if (sortKey === 'genre') {
        cmp = (a.genre ?? '').localeCompare(b.genre ?? '');
      } else if (sortKey === 'duration') {
        cmp = (a.durationSec ?? 0) - (b.durationSec ?? 0);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

  const trackCount = library.entries.length;

  return (
    <aside className="library">
      {/* ── Header ─────────────────────────────────────────────── */}
      <div className="library-head">
        <div className="lib-head-left">
          <span className="library-title">LIBRARY</span>
          {trackCount > 0 && (
            <span className="lib-track-count">{trackCount} track{trackCount !== 1 ? 's' : ''}</span>
          )}
        </div>
        <button
          className="btn lib-add-btn"
          onClick={() => fileInputRef.current?.click()}
        >
          + Add
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.flac,.aiff,.aif"
          multiple
          onChange={(e) => e.target.files && addAndAnalyse(Array.from(e.target.files))}
          hidden
        />
      </div>

      {/* ── Search bar ─────────────────────────────────────────── */}
      {library.entries.length > 0 && (
        <div className="lib-search-wrap">
          <span className="lib-search-icon">⌕</span>
          <input
            className="lib-search"
            placeholder="Search tracks, artists, genres…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="lib-search-clear" onClick={() => setSearch('')}>✕</button>
          )}
        </div>
      )}

      {/* ── Column headers / sort bar ───────────────────────────── */}
      {library.entries.length > 1 && (
        <div className="lib-col-headers">
          <button
            className={`lib-col-btn${sortKey === 'title' ? ' lib-col-active' : ''}`}
            onClick={() => handleSort('title')}
          >
            TITLE{sortArrow('title')}
          </button>
          <button
            className={`lib-col-btn lib-col-bpm${sortKey === 'bpm' ? ' lib-col-active' : ''}`}
            onClick={() => handleSort('bpm')}
          >
            BPM{sortArrow('bpm')}
          </button>
          <button
            className={`lib-col-btn lib-col-dur${sortKey === 'duration' ? ' lib-col-active' : ''}`}
            onClick={() => handleSort('duration')}
          >
            TIME{sortArrow('duration')}
          </button>
        </div>
      )}

      {/* ── Drop zone + list ───────────────────────────────────── */}
      <div
        className={`library-drop${dragOver ? ' drag-over' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {library.entries.length === 0 && (
          <div className="library-drop-hint">
            <span className="lib-drop-icon">♫</span>
            <span>Drop audio files here</span>
            <span className="lib-drop-sub">or click + Add above</span>
          </div>
        )}

        {filteredEntries.length === 0 && library.entries.length > 0 && (
          <div className="library-drop-hint" style={{ fontSize: 11 }}>
            <span className="lib-drop-icon" style={{ fontSize: 18 }}>⌕</span>
            <span>No results for "{search}"</span>
          </div>
        )}

        {filteredEntries.length > 0 && (
          <ul className="library-list">
            {filteredEntries.map((entry) => {
              const genre = entry.genre ?? entry.spectralGenre;
              const gColor = genreColor(genre);
              return (
                <li
                  key={entry.id}
                  className={`library-row${selectedId === entry.id ? ' lib-row-selected' : ''}`}
                  draggable
                  onClick={() => setSelectedId(entry.id)}
                  onDragStart={(e) => onRowDragStart(e, entry.id)}
                >
                  {/* Track icon / artwork placeholder */}
                  <div className="lib-row-icon" style={{ background: gColor }}>
                    <span className="lib-row-icon-glyph">♫</span>
                  </div>

                  {/* Main content */}
                  <div className="lib-row-content">
                    <div className="lib-row-main">
                      <span className="library-name" title={entry.file.name}>
                        {entry.title
                          ? <><strong>{entry.title}</strong>{entry.artist
                              ? <span className="lib-artist"> — {entry.artist}</span>
                              : null}</>
                          : entry.file.name.replace(/\.[^.]+$/, '')}
                      </span>
                    </div>
                    {/* Metadata chips */}
                    <div className="lib-meta-row">
                      {entry.bpm != null
                        ? <span className="lib-chip lib-chip-bpm">{entry.bpm.toFixed(0)}</span>
                        : <span className="lib-chip lib-chip-pending">…</span>}
                      {entry.durationSec != null && (
                        <span className="lib-chip lib-chip-dur">{fmtDuration(entry.durationSec)}</span>
                      )}
                      {genre && (
                        <span className="lib-chip lib-chip-genre">{genre}</span>
                      )}
                    </div>
                  </div>

                  {/* Action buttons */}
                  <div className="lib-row-actions">
                    <button
                      className="btn ghost lib-load lib-load-a"
                      onClick={(e) => { e.stopPropagation(); loadEntry(entry, deckA); }}
                      title="Load to Deck A"
                    >A</button>
                    <button
                      className="btn ghost lib-load lib-load-b"
                      onClick={(e) => { e.stopPropagation(); loadEntry(entry, deckB); }}
                      title="Load to Deck B"
                    >B</button>
                    <button
                      className="btn ghost lib-remove"
                      onClick={(e) => { e.stopPropagation(); library.remove(entry.id); }}
                      title="Remove"
                    >✕</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
