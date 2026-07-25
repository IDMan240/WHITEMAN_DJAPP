// useAnalytics.ts — DJ session analytics, tracks stats and performance insights.
//
// Tracks:
//   - Total tracks loaded (play count per session)
//   - Mixes created (recording count)
//   - Genre play frequency
//   - Session start time → session length
//   - Most-played songs
//   - AI performance tips based on patterns

import { useCallback, useEffect, useRef, useState } from 'react';

export interface TrackPlay {
  name: string;
  genre?: string;
  bpm?: number;
  playedAt: Date;
}

export interface AnalyticsSnapshot {
  totalTracksPlayed: number;
  totalMixesRecorded: number;
  sessionStartedAt: Date;
  sessionLengthMs: number;
  genreFreq: Record<string, number>;        // genre → play count
  mostPlayedSongs: Array<{ name: string; count: number }>;
  avgBpm: number | null;
  performanceTips: string[];
}

export interface UseAnalytics {
  snapshot: AnalyticsSnapshot;
  logTrackPlay: (name: string, genre?: string, bpm?: number) => void;
  logMixRecorded: () => void;
}

export function useAnalytics(): UseAnalytics {
  const sessionStart = useRef(new Date());
  const [plays, setPlays] = useState<TrackPlay[]>([]);
  const [mixCount, setMixCount] = useState(0);
  const [tick, setTick] = useState(0);

  // Tick every minute so sessionLengthMs stays live
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  void tick; // dependency

  const logTrackPlay = useCallback((name: string, genre?: string, bpm?: number) => {
    setPlays((prev) => [...prev, { name, genre, bpm, playedAt: new Date() }]);
  }, []);

  const logMixRecorded = useCallback(() => {
    setMixCount((c) => c + 1);
  }, []);

  // Derive snapshot
  const genreFreq: Record<string, number> = {};
  for (const p of plays) {
    if (p.genre) genreFreq[p.genre] = (genreFreq[p.genre] ?? 0) + 1;
  }

  const nameCount: Record<string, number> = {};
  for (const p of plays) nameCount[p.name] = (nameCount[p.name] ?? 0) + 1;
  const mostPlayedSongs = Object.entries(nameCount)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const bpms = plays.filter((p) => p.bpm != null).map((p) => p.bpm!);
  const avgBpm = bpms.length > 0 ? Math.round(bpms.reduce((a, b) => a + b, 0) / bpms.length) : null;

  const performanceTips = buildTips({ plays, genreFreq, avgBpm, mixCount });

  const snapshot: AnalyticsSnapshot = {
    totalTracksPlayed: plays.length,
    totalMixesRecorded: mixCount,
    sessionStartedAt: sessionStart.current,
    sessionLengthMs: Date.now() - sessionStart.current.getTime(),
    genreFreq,
    mostPlayedSongs,
    avgBpm,
    performanceTips,
  };

  return { snapshot, logTrackPlay, logMixRecorded };
}

// ── AI performance tips ───────────────────────────────────────────────────────
function buildTips(ctx: {
  plays: TrackPlay[];
  genreFreq: Record<string, number>;
  avgBpm: number | null;
  mixCount: number;
}): string[] {
  const tips: string[] = [];

  if (ctx.plays.length === 0) {
    tips.push('🎵 Load some tracks and start mixing to see your performance analytics!');
    return tips;
  }

  // Genre diversity
  const genres = Object.keys(ctx.genreFreq);
  if (genres.length === 1) {
    tips.push(`🎯 You're mixing exclusively in ${genres[0]} — try blending in a complementary genre for variety.`);
  } else if (genres.length >= 4) {
    tips.push(`🌍 Great genre diversity! You're spanning ${genres.length} genres — keep an eye on harmonic compatibility between switches.`);
  }

  // BPM range
  const bpms = ctx.plays.filter((p) => p.bpm != null).map((p) => p.bpm!);
  if (bpms.length >= 2) {
    const min = Math.min(...bpms);
    const max = Math.max(...bpms);
    const range = max - min;
    if (range > 30) {
      tips.push(`⚡ Wide BPM range (${min}–${max}). Use pitch-shifting transitions or double-time drops to bridge large tempo changes.`);
    } else if (range < 8) {
      tips.push(`✅ Tight BPM range (${min}–${max}) — smooth mixing territory. You can blend crossfader slowly without jarring tempo shifts.`);
    }
  }

  // Recording
  if (ctx.mixCount === 0 && ctx.plays.length >= 3) {
    tips.push('💿 You\'ve been mixing for a while — hit Record to capture your session!');
  } else if (ctx.mixCount >= 3) {
    tips.push(`🏆 ${ctx.mixCount} mixes recorded this session — great productivity!`);
  }

  // Repeat plays
  const repeats = Object.entries(
    ctx.plays.reduce((acc, p) => { acc[p.name] = (acc[p.name] ?? 0) + 1; return acc; }, {} as Record<string, number>)
  ).filter(([, c]) => c > 1);
  if (repeats.length > 0) {
    const [topName] = repeats[0];
    tips.push(`🔁 "${topName.replace(/\.[^.]+$/, '')}" is your most-replayed track — crowd favourite!`);
  }

  if (ctx.plays.length >= 10) {
    tips.push('🎤 Pro tip: vary your intro styles — sometimes a cold drop is more impactful than a slow blend.');
  }

  if (ctx.avgBpm !== null) {
    if (ctx.avgBpm < 90) tips.push('🌊 Your average BPM is on the chill side — great for lounges and late-night sets.');
    else if (ctx.avgBpm > 130) tips.push('🔥 High average BPM detected — perfect club energy. Make sure your crowd can keep up!');
  }

  return tips.length > 0 ? tips : ['Keep mixing — analytics will build up as your session continues!'];
}
