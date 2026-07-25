// AnalyticsPanel.tsx — Stage 12: DJ session analytics and AI performance tips.

import type { UseAnalytics } from '../useAnalytics';

interface Props {
  analytics: UseAnalytics;
}

function formatSession(ms: number): string {
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (m < 1) return `${s}s`;
  return `${m}m ${s}s`;
}

export default function AnalyticsPanel({ analytics }: Props) {
  const { snapshot } = analytics;
  const {
    totalTracksPlayed, totalMixesRecorded, sessionLengthMs,
    genreFreq, mostPlayedSongs, avgBpm, performanceTips,
  } = snapshot;

  const topGenres = Object.entries(genreFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const maxGenreCount = topGenres[0]?.[1] ?? 1;

  return (
    <div className="analytics-panel">

      {/* ── Stat cards ── */}
      <div className="an-stats-row">
        <div className="an-stat-card">
          <div className="an-stat-value">{totalTracksPlayed}</div>
          <div className="an-stat-label">Tracks Played</div>
        </div>
        <div className="an-stat-card">
          <div className="an-stat-value">{totalMixesRecorded}</div>
          <div className="an-stat-label">Mixes Recorded</div>
        </div>
        <div className="an-stat-card">
          <div className="an-stat-value">{avgBpm ?? '—'}</div>
          <div className="an-stat-label">Avg BPM</div>
        </div>
        <div className="an-stat-card">
          <div className="an-stat-value">{formatSession(sessionLengthMs)}</div>
          <div className="an-stat-label">Session Length</div>
        </div>
      </div>

      {/* ── Most Played Songs ── */}
      {mostPlayedSongs.length > 0 && (
        <div className="an-section">
          <div className="an-section-label">🎵 Most Played</div>
          {mostPlayedSongs.map(({ name, count }) => (
            <div key={name} className="an-song-row">
              <span className="an-song-name" title={name}>
                {name.replace(/\.[^.]+$/, '')}
              </span>
              <span className="an-song-count">{count}×</span>
            </div>
          ))}
        </div>
      )}

      {/* ── Genre breakdown ── */}
      {topGenres.length > 0 && (
        <div className="an-section">
          <div className="an-section-label">🎨 Favourite Genres</div>
          {topGenres.map(([genre, count]) => (
            <div key={genre} className="an-genre-row">
              <span className="an-genre-name">{genre}</span>
              <div className="an-genre-bar-wrap">
                <div
                  className="an-genre-bar-fill"
                  style={{ width: `${Math.round((count / maxGenreCount) * 100)}%` }}
                />
              </div>
              <span className="an-genre-count">{count}</span>
            </div>
          ))}
        </div>
      )}

      {/* ── AI Performance Tips ── */}
      <div className="an-section">
        <div className="an-section-label">🤖 AI Performance Tips</div>
        {performanceTips.map((tip, i) => (
          <div key={i} className="an-tip">{tip}</div>
        ))}
      </div>

    </div>
  );
}
