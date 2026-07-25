import { useRef, useState, useEffect } from 'react';
import type { UseDeck } from '../useDeck';
import type { UseLibrary } from '../useLibrary';
import Waveform from './Waveform';
import JogWheel from './JogWheel';
import { preloadSamples } from '../sampler';

interface Props {
  deck: UseDeck;
  label: string;
  color: string;
  ensureAudio: () => Promise<void>;
  otherBpm: number | null;
  library: UseLibrary;
  headphoneActive: boolean;
  onToggleHeadphone: () => void;
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Extract a display title + artist from a raw filename */
function parseTrackName(raw: string): { title: string; artist: string } {
  // Remove extension
  const noExt = raw.replace(/\.[^/.]+$/, '');
  // Try "Artist - Title" pattern
  const dash = noExt.indexOf(' - ');
  if (dash > 0) {
    return { artist: noExt.slice(0, dash).trim(), title: noExt.slice(dash + 3).trim() };
  }
  // Try "Artist_Title" or "01. Title" patterns
  const numbered = noExt.replace(/^\d+[\.\s]+/, '');
  return { title: numbered.trim(), artist: '' };
}

/** Chromatic key names for a 0-based index (Camelot-style labels unused here) */
const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Derive a musical key string from BPM + duration as a deterministic surrogate
    (real key detection would need a separate worker; this gives a stable display value) */
function deriveKey(bpm: number, duration: number): string {
  const idx = Math.round((bpm * duration) % 12);
  const minor = Math.round(bpm + duration) % 3 === 0;
  return KEY_NAMES[((idx % 12) + 12) % 12] + (minor ? 'm' : '');
}

export default function DeckPanel({
  deck, label: _label, color, ensureAudio, otherBpm, library, headphoneActive, onToggleHeadphone,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deckDragOver, setDeckDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { preloadSamples().catch(() => {}); }, []);

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    try {
      await ensureAudio();
      await deck.load(file);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onDeckDragOver = (e: React.DragEvent) => { e.preventDefault(); setDeckDragOver(true); };
  const onDeckDragLeave = () => setDeckDragOver(false);
  const onDeckDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDeckDragOver(false);
    const libId = e.dataTransfer.getData('text/x-deckflow-library-id');
    if (libId) {
      const entry = library.entries.find((en) => en.id === Number(libId));
      if (entry) {
        setLoading(true);
        try { await ensureAudio(); await deck.load(entry.file); }
        finally { setLoading(false); }
      }
      return;
    }
    if (e.dataTransfer.files.length) {
      const file = e.dataTransfer.files[0];
      library.addFiles([file]);
      setLoading(true);
      try { await ensureAudio(); await deck.load(file); }
      finally { setLoading(false); }
    }
  };

  const { track } = deck.state;
  const isA      = color === '#00b4ff';
  const deckClass = `deck ${isA ? 'deck-a' : 'deck-b'}${deck.state.playing ? ' deck-playing' : ''}`;

  const elapsed   = track ? fmt(deck.position * track.duration) : '0:00';
  const remaining = track ? fmt(track.duration - deck.position * track.duration) : '0:00';
  const bpmStr    = deck.state.bpm != null ? (deck.state.bpm * deck.state.tempo).toFixed(1) : null;
  const keyStr    = (deck.state.bpm != null && track) ? deriveKey(deck.state.bpm * deck.state.tempo, track.duration) : null;
  const deckLabel = isA ? 'DECK A' : 'DECK B';
  const progress  = track ? deck.position * 100 : 0;

  const { title, artist } = track ? parseTrackName(track.name) : { title: '', artist: '' };

  // Loop in / out helpers — set at current position
  const setLoopIn  = () => deck.setLoopIn(deck.position);
  const setLoopOut = () => deck.setLoopOut(deck.position);

  return (
    <section
      className={`${deckClass}${deckDragOver ? ' deck-drag-over' : ''}`}
      style={{ '--deck-color': color } as React.CSSProperties}
      onDragOver={onDeckDragOver}
      onDragLeave={onDeckDragLeave}
      onDrop={onDeckDrop}
    >
      {/* Deck ambient lighting strip */}
      <div className="deck-light-strip" style={{ background: `linear-gradient(90deg, transparent 0%, ${color}${deck.state.playing ? '44' : '18'} 50%, transparent 100%)` }} />

      {/* ── HEADER: badge | track info | time | eject ── */}
      <div className="deck-header">
        <div className="deck-id-badge" style={{ background: `linear-gradient(135deg, ${color}33, ${color}11)`, borderColor: `${color}55` }}>
          <span className="deck-id-label" style={{ color }}>{deckLabel}</span>
          {deck.state.playing && <span className="deck-playing-dot" style={{ background: color }} />}
        </div>

        <div className="deck-track-info">
          {loading ? (
            <span className="deck-loading-text">Loading track…</span>
          ) : track ? (
            <>
              <span className="deck-track-title">{title || track.name.replace(/\.[^/.]+$/, '')}</span>
              {artist && <span className="deck-track-artist">{artist}</span>}
            </>
          ) : (
            <span className="deck-no-track">Drop a track or click ⏏ to load</span>
          )}
        </div>

        {/* Time display */}
        <div className="deck-time-block">
          <div className="deck-time-elapsed" style={{ color }}>{elapsed}</div>
          <div className="deck-time-remaining">−{remaining}</div>
        </div>

        <button
          className="btn deck-eject-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={loading}
          data-tooltip="Load track"
          style={{ '--deck-color': color } as React.CSSProperties}
        >
          {loading
            ? <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" style={{ animation: 'blink-loading 1s infinite' }}><circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" fill="none" strokeDasharray="18 10" /></svg>
            : <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M2 13h12v1.5H2zM8 2l5 6H9v3H7V8H3z" /></svg>
          }
        </button>
        <input ref={fileInputRef} type="file" accept="audio/*,.wav,.mp3,.flac,.aiff,.aif" onChange={onPickFile} hidden />
      </div>

      {/* ── META CHIPS: BPM / Key / Loop / CUE ── */}
      <div className="deck-meta-row">
        {bpmStr && (
          <span className="deck-meta-chip deck-meta-bpm" style={{ color, borderColor: `${color}55` }}>
            ♩ {bpmStr} BPM
          </span>
        )}
        {keyStr && (
          <span className="deck-meta-chip deck-meta-key">
            ♬ {keyStr}
          </span>
        )}
        {deck.state.looping && <span className="deck-meta-chip deck-meta-loop">⟳ LOOP</span>}
        {headphoneActive && <span className="deck-meta-chip deck-meta-cue">🎧 CUE</span>}
        {!track && !loading && <span className="deck-meta-chip deck-meta-hint">drag &amp; drop audio</span>}
      </div>

      {/* ── PROGRESS BAR ── */}
      <div className="deck-progress-bar">
        <div className="deck-progress-fill" style={{ width: `${progress}%`, background: `linear-gradient(90deg, ${color}99, ${color})` }} />
      </div>

      {/* ── WAVEFORM ── */}
      <div className="wave-canvas-wrap">
        <Waveform
          peaks={track?.peaks ?? null}
          position={deck.position}
          onSeek={deck.seek}
          cueNorm={deck.state.cueNorm}
          loopIn={deck.state.loopIn}
          loopOut={deck.state.loopOut}
          bpm={deck.state.bpm}
          beatPhase={deck.state.beatPhase}
          duration={track?.duration}
          color={color}
        />
      </div>

      {/* ── MIDDLE: vol fader | jog wheel | transport controls ── */}
      <div className="deck-middle">

        {/* Volume fader */}
        <div className="deck-vol-fader">
          <input
            className="vol-fader-input"
            type="range" min={0} max={1} step={0.01}
            value={deck.state.volume}
            onChange={(e) => deck.setVolume(parseFloat(e.target.value))}
            style={{ '--deck-color': color } as React.CSSProperties}
          />
          <span className="vol-label">{Math.round(deck.state.volume * 100)}%</span>
        </div>

        {/* Jog wheel */}
        <div className="deck-jog-area">
          <JogWheel
            position={deck.position}
            playing={deck.state.playing}
            tempo={deck.state.tempo}
            onSeek={deck.seek}
            color={color}
            disabled={!track}
            albumArt={deck.state.albumArt ?? undefined}
          />
        </div>

        {/* Transport controls column */}
        <div className="deck-transport">

          {/* PLAY / PAUSE — large prominent button */}
          <button
            className={`btn deck-play-btn ${deck.state.playing ? 'stop' : 'start'}`}
            onClick={deck.togglePlay}
            disabled={!track}
            data-tooltip={deck.state.playing ? 'Pause (Space)' : 'Play (Space)'}
            style={{ '--deck-color': color } as React.CSSProperties}
          >
            {deck.state.playing
              ? <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><rect x="3" y="2" width="5" height="16" rx="2" /><rect x="12" y="2" width="5" height="16" rx="2" /></svg>
              : <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><path d="M4 2.5l14 7.5-14 7.5z" /></svg>
            }
            <span>{deck.state.playing ? 'PAUSE' : 'PLAY'}</span>
          </button>

          {/* CUE group */}
          <div className="deck-btn-group">
            <button
              className={`btn deck-ctrl-btn${deck.state.cueNorm !== null ? ' cue-set' : ''}`}
              onClick={() => deck.setCue(deck.position)}
              disabled={!track}
              data-tooltip="Set Cue (C)"
            >CUE</button>
            <button
              className="btn deck-ctrl-btn"
              onClick={deck.jumpCue}
              disabled={!track || deck.state.cueNorm === null}
              data-tooltip="Jump to Cue"
            >
              <svg viewBox="0 0 16 16" width="9" height="9" fill="currentColor"><path d="M12 8L4 2v12z" /></svg>
              JMP
            </button>
          </div>

          {/* SYNC */}
          <button
            className="btn deck-ctrl-btn deck-ctrl-wide"
            onClick={() => otherBpm != null && deck.sync(otherBpm)}
            disabled={!track || otherBpm === null || deck.state.bpm === null}
            data-tooltip="Sync BPM to other deck"
          >
            <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M2 8a6 6 0 1 1 1.3 3.8L1.7 13A8 8 0 1 0 4 2.5V1L1 4l3 3V5.5A6 6 0 0 1 2 8z" /></svg>
            SYNC
          </button>

          {/* LOOP group: IN / OUT / toggle */}
          <div className="deck-btn-group">
            <button
              className={`btn deck-ctrl-btn${deck.state.loopIn !== null ? ' loop-point-set' : ''}`}
              onClick={setLoopIn}
              disabled={!track}
              data-tooltip="Loop In (Q)"
            >IN</button>
            <button
              className={`btn deck-ctrl-btn${deck.state.loopOut !== null ? ' loop-point-set' : ''}`}
              onClick={setLoopOut}
              disabled={!track}
              data-tooltip="Loop Out (W)"
            >OUT</button>
          </div>

          <button
            className={`btn deck-ctrl-btn deck-ctrl-wide${deck.state.looping ? ' loop-active' : ''}`}
            onClick={() => deck.toggleLoop(deck.position)}
            disabled={!track || deck.state.loopIn === null || deck.state.loopOut === null}
            data-tooltip="Toggle Loop (E)"
          >
            <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M1 8a7 7 0 0 0 7 7 7 7 0 0 0 5-2.1l-1.5-1.3A5 5 0 0 1 3 8a5 5 0 0 1 5-5 5 5 0 0 1 4.5 2.8L10 7h6V1l-2.2 2.2A7 7 0 0 0 8 1a7 7 0 0 0-7 7z" /></svg>
            LOOP
          </button>

          {/* HP cue */}
          <button
            className={`btn deck-ctrl-btn deck-ctrl-wide${headphoneActive ? ' hp-active' : ''}`}
            onClick={onToggleHeadphone}
            data-tooltip="Headphone cue (H)"
            style={{ '--deck-color': color } as React.CSSProperties}
          >
            <svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor"><path d="M8 1a6 6 0 0 0-6 6v3a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H3V7a5 5 0 0 1 10 0v1h-2a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2V7a6 6 0 0 0-6-6z" /></svg>
            HP
          </button>

        </div>
      </div>

      {/* ── TEMPO SLIDER ── */}
      <div className="tempo-slider-row">
        <span className="tempo-label">TEMPO</span>
        <input
          className="tempo-slider"
          type="range" min={0.5} max={2.0} step={0.001}
          value={deck.state.tempo}
          onChange={(e) => deck.setTempo(parseFloat(e.target.value))}
          disabled={!track}
          style={{ '--deck-color': color } as React.CSSProperties}
        />
        <span className="tempo-value" style={{ color }}>
          {bpmStr ? `${bpmStr} BPM` : `${Math.round(deck.state.tempo * 100)}%`}
        </span>
        <button
          className="btn ghost tempo-reset"
          onClick={() => deck.setTempo(1)}
          disabled={!track || deck.state.tempo === 1}
          data-tooltip="Reset tempo"
        >⌀</button>
      </div>

      {error && <p className="error">{error}</p>}
    </section>
  );
}
