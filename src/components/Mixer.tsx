// Mixer — the crossfader between deck A and B, plus master volume.
// Includes animated VU meters for Deck A, Master, and Deck B.

import Knob from './Knob';

interface Props {
  crossfader: number;
  setCrossfader: (v: number) => void;
  masterVolume: number;
  setMasterVolume: (v: number) => void;
  levelA?: number;
  levelB?: number;
  children?: React.ReactNode;
}

// Segmented VU meter — a column of colored LED-style segments
function VuMeter({ level, color, label }: { level: number; label: string; color: string }) {
  const SEGMENTS = 18;
  const pct = Math.min(1, level);

  return (
    <div className="vu-meter">
      <div className="vu-segments">
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const threshold = (SEGMENTS - 1 - i) / SEGMENTS;
          const lit = pct > threshold;
          // Color zones: green → yellow → red
          const segPct = (SEGMENTS - 1 - i) / SEGMENTS;
          const segColor = segPct > 0.88
            ? '#ef4444'
            : segPct > 0.72
            ? '#facc15'
            : segPct > 0.50
            ? '#7aff00'
            : color;
          return (
            <div
              key={i}
              className={`vu-seg${lit ? ' vu-seg-lit' : ''}`}
              style={lit ? {
                background: segColor,
                boxShadow: `0 0 5px ${segColor}99, 0 0 2px ${segColor}`,
              } : undefined}
            />
          );
        })}
      </div>
      <span className="vu-label">{label}</span>
    </div>
  );
}

export default function Mixer({ crossfader, setCrossfader, masterVolume, setMasterVolume, levelA = 0, levelB = 0, children }: Props) {
  // Compute master level from both decks weighted by crossfader position
  const t = (crossfader + 1) / 2;
  const gainA = Math.cos(t * Math.PI * 0.5);
  const gainB = Math.sin(t * Math.PI * 0.5);
  const masterLevel = Math.min(1, (levelA * gainA + levelB * gainB) * masterVolume);

  return (
    <section className="mixer">
      {children}
      {/* VU meters row */}
      <div className="vu-row">
        <VuMeter level={levelA} color="#00b8ff" label="A" />
        <VuMeter level={masterLevel} color="#00e676" label="M" />
        <VuMeter level={levelB} color="#ff3f61" label="B" />
      </div>

      {/* Master volume knob */}
      <Knob
        label="MASTER"
        value={masterVolume}
        min={0}
        max={1}
        defaultValue={0.8}
        onChange={setMasterVolume}
        format={(v) => `${Math.round(v * 100)}`}
      />

      {/* Crossfader */}
      <div className="xfader">
        <div className="xfader-ends">
          <span style={{ color: 'var(--deck-a)' }}>A</span>
          <span className="xfader-center-label">XFADER</span>
          <span style={{ color: 'var(--deck-b)' }}>B</span>
        </div>
        <input
          className="xfader-input"
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={crossfader}
          onChange={(e) => setCrossfader(parseFloat(e.target.value))}
          onDoubleClick={() => setCrossfader(0)}
          title="Double-click to center"
        />
        {/* Position indicator */}
        <div className="xfader-pos-row">
          <div
            className="xfader-pos-dot"
            style={{
              left: `calc(${((crossfader + 1) / 2) * 100}% - 5px)`,
              background: crossfader < -0.1 ? 'var(--deck-a)' : crossfader > 0.1 ? 'var(--deck-b)' : 'var(--green)',
            }}
          />
        </div>
      </div>
    </section>
  );
}
