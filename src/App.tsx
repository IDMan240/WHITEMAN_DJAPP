import { useCallback, useEffect, useRef, useState } from 'react';
import { el } from '@elemaudio/core';
import { initAudio, getRuntime } from './audio';
import { buildDeckSignal } from './deck';
import { useDeck } from './useDeck';
import { useLibrary } from './useLibrary';
import { useAI } from './useAI';
import { useRecording } from './useRecording';
import { useAnalytics } from './useAnalytics';
import { usePads } from './usePads';
import { PAD_BANKS } from './usePads';
import DeckPanel from './components/DeckPanel';
import DeckControls from './components/DeckControls';
import Mixer from './components/Mixer';
import Library from './components/Library';
import AIAssistant from './components/AIAssistant';

// Keyboard shortcuts (when not typing in an input):
//   Space      — play/pause the deck that is currently playing, or Deck A if neither
//   A / L      — play/pause Deck A / Deck B explicitly
//   Q / W      — Loop In / Loop Out on the active deck
//   E          — toggle Loop on the active deck
//   C          — Set Cue on the active deck
//   H          — toggle headphone cue on active deck

function useClock() {
  const [time, setTime] = useState(() => new Date().toLocaleTimeString());
  useEffect(() => {
    const id = setInterval(() => setTime(new Date().toLocaleTimeString()), 1000);
    return () => clearInterval(id);
  }, []);
  return time;
}

export default function App() {
  const [audioReady, setAudioReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clock = useClock();

  const deckA = useDeck('A', audioReady);
  const deckB = useDeck('B', audioReady);
  const library = useLibrary();
  const recording = useRecording();
  const analytics = useAnalytics();
  const pads = usePads();

  const [crossfader, setCrossfader] = useState(0);
  const [masterVolume, setMasterVolume] = useState(0.8);

  const [headphoneA, setHeadphoneA] = useState(false);
  const [headphoneB, setHeadphoneB] = useState(false);

  const handleVoiceAction = useCallback((action: string) => {
    if (action === 'LOOP_ON')  { const active = deckB.state.playing && !deckA.state.playing ? deckB : deckA; active.toggleLoop(active.position); }
    if (action === 'LOOP_OFF') { const active = deckB.state.playing && !deckA.state.playing ? deckB : deckA; active.toggleLoop(active.position); }
    if (action === 'NEXT_TRACK') {
      const loaded = new Set([deckA.state.track?.name, deckB.state.track?.name]);
      const next = library.entries.find((e) => !loaded.has(e.file.name));
      if (next) {
        ensureAudio().then(() => {
          if (!deckA.state.track) deckA.load(next.file);
          else deckB.load(next.file);
        });
      }
    }
    if (action.startsWith('LOAD_REC:')) {
      const id = parseInt(action.split(':')[1]);
      const entry = library.entries.find((e) => e.id === id);
      if (entry) {
        ensureAudio().then(() => {
          if (!deckA.state.track) deckA.load(entry.file);
          else deckB.load(entry.file);
        });
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckA, deckB, library.entries]);

  const ai = useAI(library, deckA, deckB, setCrossfader, handleVoiceAction);

  const deckARef = useRef(deckA);
  deckARef.current = deckA;
  const deckBRef = useRef(deckB);
  deckBRef.current = deckB;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA') return;
      const a = deckARef.current;
      const b = deckBRef.current;
      const active = b.state.playing && !a.state.playing ? b : a;
      switch (e.code) {
        case 'Space': e.preventDefault(); active.togglePlay(); break;
        case 'KeyA':  a.togglePlay(); break;
        case 'KeyL':  b.togglePlay(); break;
        case 'KeyQ':  active.setLoopIn(active.position); break;
        case 'KeyW':  active.setLoopOut(active.position); break;
        case 'KeyE':  active.toggleLoop(active.position); break;
        case 'KeyC':  active.setCue(active.position); break;
        case 'KeyH':
          if (active === a) setHeadphoneA((v) => !v);
          else setHeadphoneB((v) => !v);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const ensureAudio = useCallback(async () => {
    await initAudio();
    setAudioReady(true);
  }, []);

  useEffect(() => {
    if (!audioReady) return;
    const rt = getRuntime();
    if (!rt) return;

    const silence = el.const({ value: 0 });
    const a = buildDeckSignal(deckA.state);
    const b = buildDeckSignal(deckB.state);
    const aL = a?.left ?? silence;
    const aR = a?.right ?? silence;
    const bL = b?.left ?? silence;
    const bR = b?.right ?? silence;

    const t = (crossfader + 1) / 2;
    const gainA = el.const({ key: 'xfade_a', value: Math.cos(t * Math.PI * 0.5) });
    const gainB = el.const({ key: 'xfade_b', value: Math.sin(t * Math.PI * 0.5) });
    const master = el.const({ key: 'master_vol', value: masterVolume });

    const outL = el.mul(el.add(el.mul(aL, gainA), el.mul(bL, gainB)), master);
    const outR = el.mul(el.add(el.mul(aR, gainA), el.mul(bR, gainB)), master);

    rt.core.render(outL, outR).catch((e) => setError(String(e)));
  }, [audioReady, deckA.state, deckB.state, crossfader, masterVolume]);

  return (
    <main className="app">
      <header className="topbar">
        <h1>
          <img src="/assets/logo.png" alt="WHITEMAN_DJAPP logo" className="topbar-logo" />
          WHITEMAN_DJAPP
        </h1>
        <span className="kbd-hint">
          <kbd>Space</kbd> play
          <kbd>A</kbd>/<kbd>L</kbd> decks
          <kbd>Q</kbd>/<kbd>W</kbd> loop
          <kbd>C</kbd> cue
          <kbd>H</kbd> hp
        </span>
        <div className="hp-cue-row">
          <button className={`hp-cue-btn${headphoneA ? ' hp-cue-active' : ''}`}
            onClick={() => setHeadphoneA((v) => !v)} title="Headphone cue Deck A">
            <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M8 1a6 6 0 0 0-6 6v3a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H3V7a5 5 0 0 1 10 0v1h-2a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2V7a6 6 0 0 0-6-6z"/></svg> A
          </button>
          <button className={`hp-cue-btn${headphoneB ? ' hp-cue-active' : ''}`}
            onClick={() => setHeadphoneB((v) => !v)} title="Headphone cue Deck B">
            <svg viewBox="0 0 16 16" width="10" height="10" fill="currentColor"><path d="M8 1a6 6 0 0 0-6 6v3a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H3V7a5 5 0 0 1 10 0v1h-2a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2V7a6 6 0 0 0-6-6z"/></svg> B
          </button>
        </div>
        <span className="app-clock">{clock}</span>
      </header>

      <div className="dj-station">
        <div className="dj-decks">
          <DeckPanel
            deck={deckA} label="Deck A" color="#00b4ff"
            ensureAudio={ensureAudio}
            otherBpm={deckB.state.bpm !== null ? deckB.state.bpm * deckB.state.tempo : null}
            library={library}
            headphoneActive={headphoneA}
            onToggleHeadphone={() => setHeadphoneA((v) => !v)}
          />
          <Mixer
            crossfader={crossfader}
            setCrossfader={setCrossfader}
            masterVolume={masterVolume}
            setMasterVolume={setMasterVolume}
            levelA={deckA.level}
            levelB={deckB.level}
          />
          <DeckPanel
            deck={deckB} label="Deck B" color="#ff4466"
            ensureAudio={ensureAudio}
            otherBpm={deckA.state.bpm !== null ? deckA.state.bpm * deckA.state.tempo : null}
            library={library}
            headphoneActive={headphoneB}
            onToggleHeadphone={() => setHeadphoneB((v) => !v)}
          />
        </div>

        <div className="console">
          <DeckControls deck={deckA} />

          {/* ── Centre pad grid: 4×2 dot buttons, tooltip on hover ── */}
          <div className="console-pad-grid">
            {PAD_BANKS.map((bank) => (
              <button
                key={bank.id}
                className={`console-pad-btn${pads.activeBank === bank.id ? ' console-pad-btn-active' : ''}`}
                style={{ '--bank-color': bank.color } as React.CSSProperties}
                onClick={() => {
                  pads.setActiveBank(bank.id);
                  ensureAudio().then(() => pads.fire(bank.id, 0));
                }}
                data-tooltip={bank.label}
              >
                <span className="console-pad-dot" style={{ background: bank.color }} />
              </button>
            ))}
          </div>

          <DeckControls deck={deckB} />
        </div>

      </div>

      <Library library={library} deckA={deckA} deckB={deckB} ensureAudio={ensureAudio} />

      <AIAssistant
        ai={ai}
        library={library}
        deckA={deckA}
        deckB={deckB}
        ensureAudio={ensureAudio}
        recording={recording}
        analytics={analytics}
      />

      {error && <p className="error">{error}</p>}
    </main>
  );
}
