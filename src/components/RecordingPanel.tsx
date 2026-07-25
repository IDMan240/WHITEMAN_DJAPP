// RecordingPanel.tsx — Stage 11: Record, save, download DJ mixes.

import type { UseRecording } from '../useRecording';
import { formatDuration } from '../useRecording';

interface Props {
  recording: UseRecording;
}

export default function RecordingPanel({ recording }: Props) {
  const { isRecording, recordings, startRecording, stopRecording,
          deleteRecording, downloadRecording, recordingMs } = recording;

  const handleStart = async () => {
    const err = await startRecording();
    if (err) alert(err);
  };

  return (
    <div className="rec-panel">
      {/* ── Record button row ── */}
      <div className="rec-panel-controls">
        {!isRecording ? (
          <button className="btn rec-start-btn" onClick={handleStart}>
            ⏺ Start Recording
          </button>
        ) : (
          <button className="btn rec-stop-btn" onClick={stopRecording}>
            ⏹ Stop — {formatDuration(recordingMs)}
          </button>
        )}
        {isRecording && (
          <span className="rec-live-badge">
            <span className="rec-live-dot" />
            LIVE REC
          </span>
        )}
      </div>

      {isRecording && (
        <div className="rec-panel-hint">
          Recording mix… playback will be captured. Stop to save.
        </div>
      )}

      {/* ── Saved recordings list ── */}
      {recordings.length > 0 && (
        <div className="rec-saved-list">
          <div className="rec-saved-label">💿 Saved Recordings ({recordings.length})</div>
          {recordings.map((r) => (
            <div key={r.id} className="rec-saved-row">
              <div className="rec-saved-info">
                <span className="rec-saved-name">{r.name}</span>
                <span className="rec-saved-meta">
                  {formatDuration(r.durationMs)} · {(r.blob.size / 1024).toFixed(0)} KB
                </span>
              </div>
              <div className="rec-saved-actions">
                <audio controls src={r.url} className="rec-saved-player" />
                <button
                  className="btn ghost rec-dl-btn"
                  onClick={() => downloadRecording(r.id, 'webm')}
                  title="Download"
                >⬇ Save</button>
                <button
                  className="btn ghost rec-del-btn"
                  onClick={() => deleteRecording(r.id)}
                  title="Delete"
                >✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {recordings.length === 0 && !isRecording && (
        <div className="rec-panel-empty">
          Hit ⏺ to record your live mix. Your recordings will appear here — download as WebM audio.
        </div>
      )}
    </div>
  );
}
