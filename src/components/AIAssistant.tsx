// AIAssistant.tsx — AI DJ assistant panel.
// Features: chat, voice, transition, playlist, recommendations,
//           AI beat match (Stage 8), AI FX suggestions (Stage 9),
//           voice assistant (Stage 10), recording (Stage 11), analytics (Stage 12).

import { useEffect, useRef, useState } from 'react';
import type { UseAI } from '../useAI';
import type { UseLibrary } from '../useLibrary';
import type { UseDeck } from '../useDeck';
import type { UseRecording } from '../useRecording';
import type { UseAnalytics } from '../useAnalytics';
import RecordingPanel from './RecordingPanel';
import AnalyticsPanel from './AnalyticsPanel';

function StarRating({ stars }: { stars: number }) {
  return (
    <span className="rec-stars" aria-label={`${stars} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < stars ? 'rec-star rec-star-on' : 'rec-star rec-star-off'}>★</span>
      ))}
    </span>
  );
}

interface Props {
  ai: UseAI;
  library: UseLibrary;
  deckA: UseDeck;
  deckB: UseDeck;
  ensureAudio: () => Promise<void>;
  recording: UseRecording;
  analytics: UseAnalytics;
}

export default function AIAssistant({ ai, library, deckA, deckB, ensureAudio, recording, analytics }: Props) {
  const [tab, setTab] = useState<'chat' | 'transition' | 'playlist' | 'recommend' | 'record' | 'analytics'>('chat');
  const [autoSyncMsg, setAutoSyncMsg] = useState('');
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const prevMsgCount = useRef(ai.messages.length);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll chat to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ai.messages]);

  const onSend = () => {
    if (!input.trim()) return;
    setIsTyping(true);
    ai.sendMessage(input.trim());
    setInput('');
    inputRef.current?.focus();
  };

  // Show typing indicator until the AI replies
  useEffect(() => {
    if (ai.messages.length > prevMsgCount.current) {
      setIsTyping(false);
    }
    prevMsgCount.current = ai.messages.length;
  }, [ai.messages.length]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend(); }
  };

  const bpmA = deckA.state.bpm != null ? (deckA.state.bpm * deckA.state.tempo).toFixed(1) : null;
  const bpmB = deckB.state.bpm != null ? (deckB.state.bpm * deckB.state.tempo).toFixed(1) : null;

  // Load library entry onto the next available deck
  const loadEntry = async (id: number) => {
    const entry = library.entries.find((e) => e.id === id);
    if (!entry) return;
    await ensureAudio();
    if (!deckA.state.track) { await deckA.load(entry.file); return; }
    await deckB.load(entry.file);
  };

  // Live analysis data
  const trackA = deckA.state.track;
  const trackB = deckB.state.track;
  const keyA = trackA ? (ai.keyCache.get(library.entries.find(e => e.file.name === trackA.name)?.id ?? -1)?.key ?? null) : null;
  const keyB = trackB ? (ai.keyCache.get(library.entries.find(e => e.file.name === trackB.name)?.id ?? -1)?.key ?? null) : null;

  return (
    <aside className="ai-panel">
      {/* ── Header ──────────────────────────────────────────── */}
      <div className="ai-header">
        <span className="ai-title">AI DJ</span>
        <div className="ai-deck-status">
          {bpmA && <span className="ai-bpm ai-bpm-a">A: {bpmA}</span>}
          {bpmB && <span className="ai-bpm ai-bpm-b">B: {bpmB}</span>}
        </div>
        <button
          className={`ai-mic-btn${ai.isListening ? ' ai-mic-listening' : ''}`}
          onClick={ai.isListening ? ai.stopVoice : ai.startVoice}
          disabled={!ai.voiceSupported}
          title={ai.voiceSupported ? (ai.isListening ? 'Stop listening' : 'Start voice command') : 'Voice not supported'}
        >
          {ai.isListening
            ? <svg viewBox="0 0 16 16" width="12" height="12" fill="#ff4444"><circle cx="8" cy="8" r="7"/></svg>
            : <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M8 1a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V4a3 3 0 0 1 3-3zm-1 10.93A5 5 0 0 0 13 8V7h-1v1a4 4 0 0 1-8 0V7H3v1a5 5 0 0 0 4 4.9V15H5v1h6v-1H9v-2.07z"/></svg>
          }
        </button>
      </div>

      {/* ── Live Song Analysis Card ───────────────────────── */}
      {(trackA || trackB) && (
        <div className="ai-live-analysis">
          {[
            { deck: 'A', track: trackA, bpm: bpmA, key: keyA, color: '#00b8ff', playing: deckA.state.playing },
            { deck: 'B', track: trackB, bpm: bpmB, key: keyB, color: '#ff3f61', playing: deckB.state.playing },
          ].filter(d => d.track).map(d => (
            <div key={d.deck} className={`ai-analysis-row ai-analysis-${d.deck.toLowerCase()}`}>
              <span className="ai-an-badge" style={{ color: d.color, borderColor: `${d.color}44`, background: `${d.color}11` }}>
                {d.playing && <span className="ai-an-playing-dot" style={{ background: d.color }} />}
                {d.deck}
              </span>
              <span className="ai-an-name">{d.track!.name.replace(/\.[^.]+$/, '')}</span>
              {d.bpm && <span className="ai-an-chip" style={{ color: d.color }}>♩{d.bpm}</span>}
              {d.key && <span className="ai-an-chip ai-an-key">{d.key}</span>}
            </div>
          ))}
        </div>
      )}

      {/* ── Voice hint ──────────────────────────────────────── */}
      {ai.isListening && (
        <div className="ai-voice-hint">
          🎤 "Recommend next song" · "Auto Beat Match" · "Increase Bass" · "Apply Echo" · "Start Auto Mix" · "Set event Club"
        </div>
      )}

      {/* ── Tabs ────────────────────────────────────────────── */}
      <div className="ai-tabs ai-tabs-wrap">
        {(['chat', 'transition', 'recommend', 'record', 'analytics'] as const).map((t) => (
          <button key={t} className={`ai-tab${tab === t ? ' ai-tab-active' : ''}`} onClick={() => setTab(t)}>
            {t === 'chat' ? '💬 Chat'
              : t === 'transition' ? '🔀 Mix'
              : t === 'recommend' ? '⭐ AI'
              : t === 'record' ? '⏺ Rec'
              : '📊 Stats'}
          </button>
        ))}
      </div>

      {/* ── Tab content ─────────────────────────────────────── */}
      <div className="ai-body">

        {/* CHAT */}
        {tab === 'chat' && (
          <>
            <div className="ai-messages">
              {ai.messages.map((m) => (
                <div key={m.ts} className={`ai-msg ai-msg-${m.role}`}>
                  <span className="ai-msg-text">{m.text}</span>
                </div>
              ))}
              {isTyping && (
                <div className="ai-typing">
                  <span className="ai-typing-dot" />
                  <span className="ai-typing-dot" />
                  <span className="ai-typing-dot" />
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="ai-input-row">
              <input
                ref={inputRef}
                className="ai-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKey}
                placeholder={'Ask anything\u2026 \u201chow do I loop?\u201d'}
              />
              <button className="ai-send-btn" onClick={onSend} disabled={!input.trim()}>
                ↑
              </button>
            </div>
            <div className="ai-quick-prompts">
              {[
                'Recommend my next song',
                'Find songs with similar BPM',
                'How do I transition?',
                'Match BPM tips',
                'How to use hot cues',
                'Explain voice commands',
              ].map((q) => (
                <button key={q} className="ai-quick-btn" onClick={() => { setIsTyping(true); ai.sendMessage(q); setTab('chat'); }}>
                  {q}
                </button>
              ))}
            </div>
          </>
        )}

        {/* TRANSITION TIPS */}
        {tab === 'transition' && (
          <div className="ai-transition">
            <div className="ai-section-label">Smart Transition Tips</div>
            {ai.transitionTip.split('\n').map((line, i) => (
              <div key={i} className={`ai-tip-line${line.startsWith('✅') ? ' tip-good' : line.startsWith('⚠️') || line.startsWith('🔴') ? ' tip-warn' : ''}`}>
                {line}
              </div>
            ))}

            {/* Key display for both decks */}
            <div className="ai-section-label" style={{ marginTop: 10 }}>Key Detection</div>
            <div className="ai-key-row">
              <div className="ai-key-card ai-key-a">
                <span className="ai-key-deck">Deck A</span>
                <span className="ai-key-name">{deckA.state.track?.name ? (ai.keyCache.get(library.entries.find(e => e.file.name === deckA.state.track?.name)?.id ?? -1)?.key ?? '—') : '—'}</span>
                <span className="ai-key-camelot">{deckA.state.track?.name ? (ai.keyCache.get(library.entries.find(e => e.file.name === deckA.state.track?.name)?.id ?? -1)?.camelot ?? '') : ''}</span>
              </div>
              <div className="ai-key-arrow">→</div>
              <div className="ai-key-card ai-key-b">
                <span className="ai-key-deck">Deck B</span>
                <span className="ai-key-name">{deckB.state.track?.name ? (ai.keyCache.get(library.entries.find(e => e.file.name === deckB.state.track?.name)?.id ?? -1)?.key ?? '—') : '—'}</span>
                <span className="ai-key-camelot">{deckB.state.track?.name ? (ai.keyCache.get(library.entries.find(e => e.file.name === deckB.state.track?.name)?.id ?? -1)?.camelot ?? '') : ''}</span>
              </div>
            </div>
          </div>
        )}

        {/* PLAYLIST */}
        {tab === 'playlist' && (
          <div className="ai-playlist">
            <div className="ai-section-label">
              AI-sorted by BPM + key compatibility
              {(deckA.state.bpm || deckB.state.bpm) && (
                <span className="ai-pl-ref"> (ref: {(deckA.state.bpm ?? deckB.state.bpm)?.toFixed(0)} BPM)</span>
              )}
            </div>
            {ai.playlist.length === 0 && (
              <div className="ai-empty">Add tracks to the library to see AI suggestions.</div>
            )}
            {ai.playlist.map((entry) => {
              const keyData = ai.keyCache.get(entry.id);
              const compat = entry.bpm && (deckA.state.bpm || deckB.state.bpm)
                ? (deckA.state.bpm && Math.abs(entry.bpm / deckA.state.bpm - 1) < 0.08) ||
                  (deckB.state.bpm && Math.abs(entry.bpm / deckB.state.bpm - 1) < 0.08)
                : null;
              return (
                <div key={entry.id} className={`ai-pl-row${compat === true ? ' ai-pl-compat' : compat === false ? ' ai-pl-incompat' : ''}`}>
                  <div className="ai-pl-name" title={entry.file.name}>
                    {compat === true && <span className="ai-pl-dot ai-pl-dot-green" title="BPM compatible">●</span>}
                    {compat === false && <span className="ai-pl-dot ai-pl-dot-red" title="BPM gap">●</span>}
                    {entry.file.name.replace(/\.[^.]+$/, '')}
                  </div>
                  <div className="ai-pl-meta">
                    {entry.bpm && <span className="ai-pl-bpm">{entry.bpm.toFixed(0)}</span>}
                    {keyData && <span className="ai-pl-key">{keyData.camelot}</span>}
                  </div>
                  <button className="btn ghost ai-pl-load" onClick={() => loadEntry(entry.id)}>▶</button>
                </div>
              );
            })}
          </div>
        )}

        {/* SMART RECOMMENDATIONS */}
        {tab === 'recommend' && (() => {
          const refDeck  = deckA.state.track ? deckA : deckB.state.track ? deckB : null;
          const refEntry = refDeck ? library.entries.find((e) => e.file.name === refDeck.state.track?.name) : null;
          const refKeyData   = refEntry ? ai.keyCache.get(refEntry.id) : null;
          const refBpmDisplay = refDeck?.state.bpm
            ? (refDeck.state.bpm * refDeck.state.tempo).toFixed(0) : null;
          const refName  = refDeck?.state.track?.name?.replace(/\.[^.]+$/, '') ?? null;

          // Crowd energy label
          const crowdLabel = ai.crowdEnergy >= 80 ? '🔥 ON FIRE'
            : ai.crowdEnergy >= 60 ? '⚡ Pumping'
            : ai.crowdEnergy >= 40 ? '🎶 Vibing'
            : ai.crowdEnergy >= 20 ? '🌊 Warm-up'
            : '😴 Sleepy';

          const EVENT_ICONS: Record<string, string> = {
            Club: '🎉', Wedding: '💍', Lounge: '🍸', Festival: '🎪', Unknown: '🌍',
          };

          return (
            <div className="ai-recommend">

              {/* ── Context controls row ── */}
              <div className="rec-context-row">

                {/* Crowd Energy Meter */}
                <div className="rec-crowd-block">
                  <div className="rec-crowd-label">
                    🔥 Crowd Energy
                    <span className="rec-crowd-pct"> {ai.crowdEnergy}%</span>
                    <span className="rec-crowd-tag">{crowdLabel}</span>
                  </div>
                  <div className="rec-crowd-bar-wrap">
                    <div
                      className="rec-crowd-bar-fill"
                      style={{
                        width: `${ai.crowdEnergy}%`,
                        background: ai.crowdEnergy >= 70 ? '#f97316'
                          : ai.crowdEnergy >= 40 ? '#facc15'
                          : '#34d399',
                      }}
                    />
                  </div>
                  <input
                    type="range" min={0} max={100} value={ai.crowdEnergy}
                    className="rec-crowd-slider"
                    onChange={(e) => ai.setCrowdEnergy(Number(e.target.value))}
                    title="Drag to set crowd energy level"
                  />
                </div>

                {/* Event Type Selector */}
                <div className="rec-event-block">
                  <div className="rec-event-label">🌍 Event Type</div>
                  <div className="rec-event-pills">
                    {(['Club', 'Wedding', 'Lounge', 'Festival', 'Unknown'] as const).map((ev) => (
                      <button
                        key={ev}
                        className={`rec-event-pill${ai.eventType === ev ? ' rec-event-pill-active' : ''}`}
                        onClick={() => ai.setEventType(ev)}
                        title={ev}
                      >
                        {EVENT_ICONS[ev]} {ev === 'Unknown' ? 'Any' : ev}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* ── Now Playing card ── */}
              <div className="rec-now-playing">
                <div className="rec-np-label">🎵 Now Playing</div>
                {refName ? (
                  <div className="rec-np-card">
                    <div className="rec-np-name" title={refName}>{refName}</div>
                    <div className="rec-np-row1">
                      {refBpmDisplay && <span className="rec-np-chip rec-np-bpm">🎧 {refBpmDisplay} BPM</span>}
                      {refKeyData && (
                        <span className="rec-np-chip rec-np-key">
                          🔑 {refKeyData.key}<span className="rec-np-camelot"> ({refKeyData.camelot})</span>
                        </span>
                      )}
                      <span className={`rec-np-chip rec-np-deck rec-np-deck-${refDeck === deckA ? 'a' : 'b'}`}>
                        Deck {refDeck === deckA ? 'A' : 'B'}
                      </span>
                    </div>
                    {(refEntry?.genre || refEntry?.mood || refEntry?.energy) && (
                      <div className="rec-np-row2">
                        {refEntry.genre  && <span className="rec-np-badge rec-badge-genre">{refEntry.genre}</span>}
                        {refEntry.mood   && refEntry.mood !== 'Unknown'   && <span className="rec-np-badge rec-badge-mood">{refEntry.mood}</span>}
                        {refEntry.energy && refEntry.energy !== 'Unknown' && <span className="rec-np-badge rec-badge-energy">{refEntry.energy} Energy</span>}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="ai-empty" style={{ paddingTop: 6 }}>
                    Load a track on a deck to get smart recommendations.
                  </div>
                )}
              </div>

              {/* ── 🎉 Perfect Next Song ── */}
              {ai.perfectNextSong && (
                <div className="rec-perfect-card">
                  <div className="rec-perfect-label">🎉 Perfect Next Song</div>
                  <div className="rec-perfect-top">
                    <StarRating stars={ai.perfectNextSong.stars} />
                    <span className="rec-perfect-name" title={ai.perfectNextSong.entry.file.name}>
                      {ai.perfectNextSong.entry.file.name.replace(/\.[^.]+$/, '')}
                    </span>
                    <span className="rec-perfect-score">{ai.perfectNextSong.matchScore}%</span>
                    <button
                      className="btn rec-perfect-load"
                      onClick={() => loadEntry(ai.perfectNextSong!.entry.id)}
                    >▶ LOAD</button>
                  </div>
                  <div className="rec-perfect-chips">
                    {ai.perfectNextSong.entry.bpm && (
                      <span className="rec-meta-chip rec-meta-bpm">
                        🎧 {ai.perfectNextSong.entry.bpm.toFixed(0)}
                        {ai.perfectNextSong.bpmDiff !== '—' && ai.perfectNextSong.bpmDiff !== '?' && (
                          <span className="rec-bpm-diff"> {ai.perfectNextSong.bpmDiff}</span>
                        )}
                      </span>
                    )}
                    {ai.perfectNextSong.keyMatch === true  && <span className="rec-meta-chip rec-key-ok">🔑 Harmonic ✅</span>}
                    {ai.perfectNextSong.keyMatch === false && <span className="rec-meta-chip rec-key-clash">🔑 Key clash 🔴</span>}
                    {ai.perfectNextSong.entry.genre && <span className="rec-meta-chip rec-meta-genre">{ai.perfectNextSong.entry.genre}</span>}
                  </div>
                </div>
              )}

              {/* ── 🎵 Auto Mix Suggestion ── */}
              {ai.autoMixSuggestion && refName && (
                <div className="rec-automix">
                  <div className="rec-automix-label">🎵 Auto Mix Suggestion</div>
                  {ai.autoMixSuggestion.split('\n').map((line, i) => (
                    <div key={i} className="rec-automix-line">{line}</div>
                  ))}
                </div>
              )}

              {/* ── Score legend ── */}
              {refName && (
                <div className="rec-legend">
                  <span className="rec-legend-item rec-leg-bpm">BPM 40%</span>
                  <span className="rec-legend-item rec-leg-key">Key 25%</span>
                  <span className="rec-legend-item rec-leg-genre">Genre 20%</span>
                  <span className="rec-legend-item rec-leg-energy">Energy 10%</span>
                  <span className="rec-legend-item rec-leg-pref">Pref 5%</span>
                  {ai.eventType !== 'Unknown' && <span className="rec-legend-item rec-leg-event">Event +8</span>}
                </div>
              )}

              {/* ── All Recommendations ── */}
              {refName && (
                <>
                  <div className="ai-section-label" style={{ marginBottom: 4 }}>
                    🤖 AI Recommendations
                    <span className="ai-pl-ref"> · {ai.recommendations.length} track{ai.recommendations.length !== 1 ? 's' : ''}</span>
                  </div>
                  {ai.recommendations.length === 0 ? (
                    <div className="ai-empty">Add more tracks to the library to get recommendations.</div>
                  ) : (
                    <div className="rec-list">
                      {ai.recommendations.map(({ entry, matchScore, stars, bpmDiff, keyMatch, breakdown }, idx) => {
                        const keyData = ai.keyCache.get(entry.id);
                        const isPerfect = idx === 0;
                        return (
                          <div
                            key={entry.id}
                            className={`rec-row${isPerfect ? ' rec-row-perfect' : ''}${keyMatch === true ? ' rec-row-harmonic' : keyMatch === false ? ' rec-row-clash' : ''}`}
                          >
                            <div className="rec-row-top">
                              <StarRating stars={stars} />
                              <span className="rec-row-name" title={entry.file.name}>
                                {entry.file.name.replace(/\.[^.]+$/, '')}
                              </span>
                              <span className="rec-score">{matchScore}%</span>
                              <button
                                className="btn ghost rec-load-btn"
                                onClick={() => loadEntry(entry.id)}
                              >▶ LOAD</button>
                            </div>
                            <div className="rec-bar-row" title={`BPM:${breakdown.bpm} Key:${breakdown.key} Genre:${breakdown.genre} Energy:${breakdown.energy} Pref:${breakdown.pref} Event:${breakdown.event}`}>
                              <div className="rec-bar-seg rec-bar-bpm"    style={{ width: `${breakdown.bpm}%` }} />
                              <div className="rec-bar-seg rec-bar-key"    style={{ width: `${breakdown.key}%` }} />
                              <div className="rec-bar-seg rec-bar-genre"  style={{ width: `${breakdown.genre}%` }} />
                              <div className="rec-bar-seg rec-bar-energy" style={{ width: `${breakdown.energy}%` }} />
                              <div className="rec-bar-seg rec-bar-pref"   style={{ width: `${breakdown.pref}%` }} />
                              {breakdown.event > 0 && <div className="rec-bar-seg rec-bar-event" style={{ width: `${breakdown.event}%` }} />}
                            </div>
                            <div className="rec-row-meta">
                              {entry.bpm && (
                                <span className="rec-meta-chip rec-meta-bpm">
                                  🎧 {entry.bpm.toFixed(0)}
                                  {bpmDiff !== '—' && bpmDiff !== '?' && <span className="rec-bpm-diff"> {bpmDiff}</span>}
                                </span>
                              )}
                              {keyData && (
                                <span className={`rec-meta-chip rec-meta-key${keyMatch === true ? ' rec-key-ok' : keyMatch === false ? ' rec-key-clash' : ''}`}>
                                  🔑 {keyData.key}<span className="rec-np-camelot"> ({keyData.camelot})</span>
                                </span>
                              )}
                              {entry.genre  && <span className="rec-meta-chip rec-meta-genre">{entry.genre}</span>}
                              {entry.energy && entry.energy !== 'Unknown' && <span className="rec-meta-chip rec-meta-energy">{entry.energy}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* ── Stage 8: AI Beat Match ── */}
              <div className="rec-beatmatch-row">
                <button
                  className="btn rec-beatmatch-btn"
                  onClick={() => { const msg = ai.autoSync(); setAutoSyncMsg(msg); }}
                  title="AI Beat Match: sync Deck B tempo to Deck A"
                >
                  ⚡ Auto Beat Match
                </button>
                {autoSyncMsg && <span className="rec-beatmatch-msg">{autoSyncMsg}</span>}
              </div>

              {/* ── Stage 9: AI FX Suggestions ── */}
              {ai.suggestedFx.length > 0 && (
                <div className="rec-fx-suggestions">
                  <div className="rec-fx-label">💡 AI FX Suggestions</div>
                  {ai.suggestedFx.map((s, i) => (
                    <div key={i} className={`rec-fx-row rec-fx-${s.urgency}`}>
                      <div className="rec-fx-top">
                        <span className="rec-fx-name">{s.fx}</span>
                        <span className="rec-fx-urgency">{s.urgency === 'now' ? '🔴 NOW' : s.urgency === 'soon' ? '🟡 SOON' : '⚪ OPT'}</span>
                        <button
                          className="btn ghost rec-fx-apply"
                          onClick={() => {
                            if (s.fx === 'Echo')    { import('../sampler').then(m => m.triggerPadFx('Echo')); }
                            if (s.fx === 'Reverb')  { import('../sampler').then(m => m.triggerPadFx('Reverb')); }
                            if (s.fx === 'Filter')  { import('../sampler').then(m => m.triggerPadFx('Reverse')); }
                            if (s.fx === 'Stutter') { import('../sampler').then(m => m.triggerPadFx('Stutter')); }
                            if (s.fx === 'Delay')   { import('../sampler').then(m => m.triggerPadFx('Echo')); }
                          }}
                        >Apply</button>
                      </div>
                      <div className="rec-fx-reason">{s.reason}</div>
                    </div>
                  ))}
                </div>
              )}

            </div>
          );
        })()}

        {/* RECORD TAB — Stage 11 */}
        {tab === 'record' && <RecordingPanel recording={recording} />}

        {/* ANALYTICS TAB — Stage 12 */}
        {tab === 'analytics' && <AnalyticsPanel analytics={analytics} />}

      </div>
    </aside>
  );
}
