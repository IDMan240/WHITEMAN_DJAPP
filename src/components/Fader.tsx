// Fader — vertical volume fader with a live level meter beside it.

interface Props {
  value: number;
  level: number;
  onChange: (value: number) => void;
}

export default function Fader({ value, level, onChange }: Props) {
  return (
    <div className="fader">
      <span className="knob-label">VOL</span>
      <div className="fader-body">
        <input
          className="fader-input"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
        />
        <div className="meter">
          <div className="meter-fill" style={{ height: `${Math.min(100, level * 100)}%` }} />
        </div>
      </div>
      <span className="knob-value">{Math.round(value * 100)}</span>
    </div>
  );
}
