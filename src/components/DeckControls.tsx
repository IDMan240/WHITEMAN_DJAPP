// DeckControls — the per-deck mixer strip: 3-band EQ, DJ filter, volume + meter,
// and an inline 2×2 performance pad mini-grid.

import { useState } from 'react';
import type { UseDeck } from '../useDeck';
import type { PadSlot } from '../padEngine';
import Knob from './Knob';
import Fader from './Fader';

const dB = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)}`;

function filterLabel(v: number): string {
  if (Math.abs(v) < 0.02) return 'OFF';
  return v < 0 ? `LP ${Math.round(-v * 100)}` : `HP ${Math.round(v * 100)}`;
}

// ─── Mini 2×2 pad grid ────────────────────────────────────────────────────────

interface MiniPadProps {
  slot: PadSlot;
  index: number;
  onFire: () => void;
}

function MiniPad({ slot, index, onFire }: MiniPadProps) {
  const [pressed, setPressed] = useState(false);

  const handleClick = () => {
    setPressed(true);
    setTimeout(() => setPressed(false), 120);
    onFire();
  };

  return (
    <button
      className={`mini-pad${pressed ? ' mini-pad-pressed' : ''}`}
      style={{ '--pad-color': slot.color } as React.CSSProperties}
      onClick={handleClick}
      title={slot.label}
      aria-label={slot.label}
    >
      <span className="mini-pad-num">{index + 1}</span>
      <span className="mini-pad-label">{slot.label}</span>
      {slot.sample && !slot.loading && <span className="mini-pad-dot" />}
    </button>
  );
}

// ─── DeckControls ─────────────────────────────────────────────────────────────

interface DeckControlsProps {
  deck: UseDeck;
  padSlots?: PadSlot[];          // 4 slots for this side (indices 0-3 or 4-7)
  padStartIndex?: number;        // display number offset (0 or 4)
  padBankColor?: string;
  onPadFire?: (padIdx: number) => void;
}

export default function DeckControls({
  deck,
  padSlots,
  padStartIndex = 0,
  onPadFire,
}: DeckControlsProps) {
  const { state, level } = deck;

  return (
    <div className="deck-controls">
      {/* ── 2×2 Performance pad mini-grid ── */}
      {padSlots && padSlots.length === 4 && (
        <div className="mini-pad-grid">
          {padSlots.map((slot, i) => (
            <MiniPad
              key={slot.id}
              slot={slot}
              index={padStartIndex + i}
              onFire={() => onPadFire?.(padStartIndex + i)}
            />
          ))}
        </div>
      )}

      <div className="eq-group">
        <Knob label="HIGH" value={state.eqHigh} min={-12} max={12} onChange={(v) => deck.setEq('eqHigh', v)} format={dB} />
        <Knob label="MID"  value={state.eqMid}  min={-12} max={12} onChange={(v) => deck.setEq('eqMid', v)}  format={dB} />
        <Knob label="LOW"  value={state.eqLow}  min={-12} max={12} onChange={(v) => deck.setEq('eqLow', v)}  format={dB} />
      </div>
      <Knob
        label="FILTER"
        value={state.filterCutoff}
        min={-1}
        max={1}
        onChange={deck.setFilter}
        format={filterLabel}
      />
      <Knob
        label="TEMPO"
        value={state.tempo}
        min={0.5}
        max={2.0}
        defaultValue={1}
        onChange={deck.setTempo}
        format={(v) => `${Math.round(v * 100)}%`}
      />
      <Fader value={state.volume} level={level} onChange={deck.setVolume} />
    </div>
  );
}
