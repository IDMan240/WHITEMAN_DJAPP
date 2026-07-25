// useAI.ts — AI DJ assistant engine (runs 100% client-side, no API keys needed).
//
// Features:
//   • BPM-aware track recommendations from the library
//   • Automatic key detection (Camelot notation) via chromagram
//   • AI playlist suggestions ordered by harmonic + BPM compatibility
//   • Smart transition suggestions between deck A and deck B
//   • Voice commands via Web Speech API (SpeechRecognition)
//   • Chat interface — natural-language DJ assistant responses

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UseLibrary, LibraryEntry, TrackMood, TrackEnergy, EventType } from './useLibrary';
import type { UseDeck } from './useDeck';

// ── Camelot wheel ────────────────────────────────────────────────────────────
// 12 major keys + 12 minor keys mapped to Camelot position (1B–12B, 1A–12A)
const CAMELOT: Record<number, string> = {
  0: '8B',  1: '3B',  2: '10B', 3: '5B',  4: '12B', 5: '7B',
  6: '2B',  7: '9B',  8: '4B',  9: '11B', 10: '6B', 11: '1B',
};
const CAMELOT_MINOR: Record<number, string> = {
  0: '5A',  1: '12A', 2: '7A',  3: '2A',  4: '9A',  5: '4A',
  6: '11A', 7: '6A',  8: '1A',  9: '8A',  10: '3A', 11: '10A',
};

function camelotCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  const numA = parseInt(a); const numB = parseInt(b);
  const modeA = a.slice(-1); const modeB = b.slice(-1);
  if (modeA !== modeB) {
    // Relative major/minor share same number
    return numA === numB;
  }
  // Adjacent on wheel (±1)
  return Math.abs(numA - numB) === 1 || (numA === 1 && numB === 12) || (numA === 12 && numB === 1);
}

/** Chromagram-based key detection from raw Float32Array samples. */
export function detectKey(samples: Float32Array, sampleRate: number): { key: string; camelot: string } {
  const frameSize = 4096;
  const chromaSum = new Float32Array(12);
  let frames = 0;
  for (let offset = 0; offset + frameSize <= samples.length; offset += frameSize) {
    const chroma = new Float32Array(12);
    for (let i = 0; i < frameSize; i++) {
      const s = samples[offset + i];
      const freq = (i / frameSize) * sampleRate;
      if (freq < 65 || freq > 2100) continue;
      // Map frequency to pitch class
      const pitchClass = Math.round(12 * Math.log2(freq / 261.63)) % 12;
      const pc = ((pitchClass % 12) + 12) % 12;
      chroma[pc] += s * s;
    }
    for (let p = 0; p < 12; p++) chromaSum[p] += chroma[p];
    frames++;
  }
  if (frames === 0) return { key: 'C', camelot: '8B' };

  // Krumhansl–Schmuckler key profiles
  const majorProfile = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
  const minorProfile = [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  const NOTE_NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];

  let bestScore = -Infinity, bestKey = 0, isMajor = true;
  for (let root = 0; root < 12; root++) {
    let majScore = 0, minScore = 0;
    for (let i = 0; i < 12; i++) {
      majScore += chromaSum[(i + root) % 12] * majorProfile[i];
      minScore += chromaSum[(i + root) % 12] * minorProfile[i];
    }
    if (majScore > bestScore) { bestScore = majScore; bestKey = root; isMajor = true; }
    if (minScore > bestScore) { bestScore = minScore; bestKey = root; isMajor = false; }
  }
  const keyName = NOTE_NAMES[bestKey] + (isMajor ? '' : 'm');
  const camelot = isMajor ? CAMELOT[bestKey] : CAMELOT_MINOR[bestKey];
  return { key: keyName, camelot };
}

// ── BPM compatibility ────────────────────────────────────────────────────────
function bpmCompatible(a: number, b: number): boolean {
  const ratio = a / b;
  return Math.abs(ratio - 1) < 0.08 ||
         Math.abs(ratio - 2) < 0.08 ||
         Math.abs(ratio - 0.5) < 0.08;
}

function bpmDistance(a: number, b: number): number {
  const ratio = a / b;
  if (Math.abs(ratio - 1) < 0.2) return Math.abs(ratio - 1);
  if (Math.abs(ratio - 2) < 0.2) return Math.abs(ratio - 2) * 2;
  if (Math.abs(ratio - 0.5) < 0.2) return Math.abs(ratio - 0.5) * 2;
  return 1;
}

// ── Transition tip generator ─────────────────────────────────────────────────
export function generateTransitionTip(
  deckA: { bpm: number | null; key?: string; camelot?: string; name: string },
  deckB: { bpm: number | null; key?: string; camelot?: string; name: string },
): string {
  if (!deckA.bpm || !deckB.bpm) {
    return 'Load a track on both decks to get AI transition suggestions.';
  }
  const tips: string[] = [];
  const bpmOk = bpmCompatible(deckA.bpm, deckB.bpm);
  const ratio = deckA.bpm / deckB.bpm;

  if (Math.abs(ratio - 1) < 0.02) {
    tips.push(`✅ Perfect BPM match (${deckA.bpm.toFixed(1)}). Hard-cut or blend freely.`);
  } else if (bpmOk) {
    const pct = Math.abs(1 - (ratio > 1 ? ratio : 1 / ratio)) * 100;
    tips.push(`⚡ BPM close — pitch Deck B ${pct.toFixed(1)}% to sync.`);
  } else {
    const target = deckA.bpm;
    tips.push(`⚠️ BPM gap (${deckA.bpm.toFixed(1)} vs ${deckB.bpm.toFixed(1)}). Use SYNC to match, or try a filter sweep transition.`);
    tips.push(`💡 Target: set Deck B tempo to reach ${target.toFixed(1)} BPM.`);
  }

  if (deckA.camelot && deckB.camelot) {
    if (camelotCompatible(deckA.camelot, deckB.camelot)) {
      tips.push(`🎵 Keys compatible (${deckA.camelot} → ${deckB.camelot}). No harmonic clash.`);
    } else {
      tips.push(`🔴 Key clash (${deckA.camelot} vs ${deckB.camelot}). Use a low-pass filter or EQ cut to mask the transition.`);
    }
  }

  // Energy-based suggestion based on BPM
  if (deckB.bpm > deckA.bpm * 1.05) {
    tips.push('📈 Energy rising — transition into a drop or filter-open moment.');
  } else if (deckB.bpm < deckA.bpm * 0.95) {
    tips.push('📉 Energy falling — use a long reverb tail or echo freeze to exit cleanly.');
  } else {
    tips.push('🔄 Same energy level — blend crossfader slowly over 16–32 bars.');
  }

  return tips.join('\n');
}

// ── Playlist suggester ───────────────────────────────────────────────────────
export function suggestPlaylist(
  entries: LibraryEntry[],
  startBpm: number | null,
  keyCache: Map<number, { key: string; camelot: string }>,
): LibraryEntry[] {
  if (entries.length < 2) return [...entries];
  const scored = entries.map((e) => {
    let score = 0;
    if (startBpm && e.bpm) {
      score += bpmCompatible(startBpm, e.bpm) ? 40 : Math.max(0, 30 - bpmDistance(startBpm, e.bpm) * 30);
    }
    const keyData = keyCache.get(e.id);
    if (keyData) score += 20; // bonus for analysed key
    return { e, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.e);
}

// ── AI FX Suggestions ────────────────────────────────────────────────────────
export interface FxSuggestion {
  fx: string;           // 'Echo' | 'Reverb' | 'Filter' | 'Delay' | 'Stutter'
  reason: string;       // human-readable explanation
  urgency: 'now' | 'soon' | 'optional';
}

export function suggestFx(
  deckA: { bpm: number | null; playing: boolean; position: number; filterCutoff: number; name: string },
  deckB: { bpm: number | null; playing: boolean; position: number; name: string },
): FxSuggestion[] {
  const suggestions: FxSuggestion[] = [];
  const activeDeck = deckA.playing ? deckA : deckB.playing ? deckB : null;
  if (!activeDeck) return suggestions;

  const pos = activeDeck.position; // 0–1 normalised

  // Near track end: echo or reverb fade-out
  if (pos > 0.88) {
    suggestions.push({ fx: 'Echo', reason: 'Track approaching outro — echo creates a smooth fade-out exit', urgency: 'now' });
    suggestions.push({ fx: 'Reverb', reason: 'Add reverb tail before the track ends for a seamless blend', urgency: 'now' });
  }

  // Mid-track buildup zone (60–80%): filter sweep or delay
  if (pos >= 0.58 && pos <= 0.80) {
    suggestions.push({ fx: 'Filter', reason: 'Filter sweep during buildup raises tension before a drop', urgency: 'soon' });
    suggestions.push({ fx: 'Delay', reason: 'Delay on a rising element enhances the buildup effect', urgency: 'soon' });
  }

  // Two decks playing, near crossfade: reverb + filter for transition
  if (deckA.playing && deckB.playing) {
    suggestions.push({ fx: 'Filter', reason: 'Filter sweep masks the blend point during a live transition', urgency: 'now' });
    if (deckA.bpm && deckB.bpm && Math.abs(deckA.bpm - deckB.bpm) > 8) {
      suggestions.push({ fx: 'Echo', reason: 'Large BPM gap — echo masks the tempo mismatch on the outgoing track', urgency: 'now' });
    }
  }

  // Early track (0–20%): stutter for energy intro
  if (pos < 0.20 && activeDeck.playing) {
    suggestions.push({ fx: 'Stutter', reason: 'Stutter effect on the intro builds crowd anticipation', urgency: 'optional' });
  }

  return suggestions.slice(0, 4); // max 4 suggestions
}

// ── AI Beat Matching ──────────────────────────────────────────────────────────
export function getAutoSyncAction(
  deckA: { bpm: number | null; tempo: number },
  deckB: { bpm: number | null; tempo: number },
): { syncB: boolean; targetBpm: number | null; note: string } {
  if (!deckA.bpm || !deckB.bpm)
    return { syncB: false, targetBpm: null, note: 'Load tracks on both decks to use AI Beat Match.' };
  const targetBpm = deckA.bpm * deckA.tempo;
  const currentBBpm = deckB.bpm * deckB.tempo;
  if (Math.abs(targetBpm - currentBBpm) < 0.3)
    return { syncB: false, targetBpm, note: `✅ Already in sync at ${targetBpm.toFixed(1)} BPM.` };
  return {
    syncB: true,
    targetBpm,
    note: `🎯 Syncing Deck B from ${currentBBpm.toFixed(1)} → ${targetBpm.toFixed(1)} BPM.`,
  };
}

// ── Smart Song Recommendations ───────────────────────────────────────────────
// Scoring formula:
//   40% BPM Match + 25% Key Match + 20% Genre Match + 10% Energy Match + 5% User Preference

export interface ScoreBreakdown {
  bpm:    number;  // 0–40
  key:    number;  // 0–25
  genre:  number;  // 0–20
  energy: number;  // 0–10
  pref:   number;  // 0–5
  event:  number;  // bonus from event type context (up to +8 pts)
}

export interface SongRecommendation {
  entry: LibraryEntry;
  matchScore: number;          // 0–100 final weighted score
  stars: number;               // 1–5 derived from matchScore
  bpmDiff: string;             // e.g. "+2 BPM" or "exact"
  keyMatch: boolean | null;
  breakdown: ScoreBreakdown;
}

// Energy compatibility map — adjacent levels are semi-compatible
function energyScore(ref: TrackEnergy | undefined, candidate: TrackEnergy | undefined): number {
  if (!ref || ref === 'Unknown' || !candidate || candidate === 'Unknown') return 5; // neutral
  if (ref === candidate) return 10;
  const order: TrackEnergy[] = ['Low', 'Medium', 'High'];
  const ri = order.indexOf(ref); const ci = order.indexOf(candidate);
  return Math.abs(ri - ci) === 1 ? 6 : 2; // adjacent = partial credit
}

// Mood-to-energy mapping for energy inference when energy tag missing
const MOOD_ENERGY: Record<TrackMood, TrackEnergy> = {
  Party: 'High', Happy: 'Medium', Chill: 'Low', Romantic: 'Low', Unknown: 'Unknown',
};

// Event-type → preferred genres + energy map
const EVENT_PROFILE: Record<EventType, { genres: string[]; energy: TrackEnergy }> = {
  Club:     { genres: ['House', 'Hip-Hop', 'Afrobeats', 'Pop'],        energy: 'High' },
  Wedding:  { genres: ['R&B/Soul', 'Pop', 'Afrobeats', 'Country/Folk'], energy: 'Medium' },
  Lounge:   { genres: ['R&B/Soul', 'Jazz', 'Chill', 'Pop'],             energy: 'Low' },
  Festival: { genres: ['House', 'Rock', 'Pop', 'Latin', 'Reggae'],      energy: 'High' },
  Unknown:  { genres: [],                                                energy: 'Unknown' },
};

export function computeRecommendations(
  entries: LibraryEntry[],
  refBpm: number | null,
  refCamelot: string | undefined,
  refGenre: string | undefined,
  refEnergy: TrackEnergy | undefined,
  refMood: TrackMood | undefined,
  keyCache: Map<number, { key: string; camelot: string }>,
  excludeNames: Set<string>,
  crowdEnergy: number,     // 0–100 slider
  eventType: EventType,
): SongRecommendation[] {
  const candidates = entries.filter((e) => !excludeNames.has(e.file.name));
  if (candidates.length === 0) return [];

  // Max play count in library — used to normalise user-preference score
  const maxPlays = Math.max(1, ...entries.map((e) => e.playCount));

  // Effective energy for the reference track
  const refEffectiveEnergy: TrackEnergy =
    refEnergy && refEnergy !== 'Unknown' ? refEnergy
    : refMood ? MOOD_ENERGY[refMood]
    : 'Unknown';

  return candidates
    .map((entry) => {
      // ── 40% BPM Match ────────────────────────────────────
      let bpmDiff = '—';
      let bpmPts = 20; // neutral when BPM unknown
      if (refBpm && entry.bpm) {
        const diff = entry.bpm - refBpm;
        const absDiff = Math.abs(diff);
        bpmDiff = absDiff < 0.5 ? 'exact' : `${diff > 0 ? '+' : ''}${diff.toFixed(0)} BPM`;
        if (bpmCompatible(refBpm, entry.bpm)) {
          bpmPts = Math.round(Math.max(28, 40 - bpmDistance(refBpm, entry.bpm) * 48));
        } else {
          bpmPts = Math.round(Math.max(0, 16 - absDiff * 0.6));
        }
      } else if (!entry.bpm) {
        bpmDiff = '?';
      }

      // ── 25% Key Match ─────────────────────────────────────
      let keyMatch: boolean | null = null;
      let keyPts = 12; // neutral
      const keyData = keyCache.get(entry.id);
      if (refCamelot && keyData) {
        keyMatch = camelotCompatible(refCamelot, keyData.camelot);
        keyPts = keyMatch ? 25 : 4;
      }

      // ── 20% Genre Match ───────────────────────────────────
      let genrePts = 10; // neutral
      if (refGenre && entry.genre) {
        genrePts = refGenre === entry.genre ? 20 : 4;
      }

      // ── 10% Energy Match ──────────────────────────────────
      const candEnergy: TrackEnergy =
        entry.energy && entry.energy !== 'Unknown' ? entry.energy
        : entry.mood ? MOOD_ENERGY[entry.mood]
        : 'Unknown';
      const energyPts = energyScore(refEffectiveEnergy, candEnergy);

      // ── 5% User Preference (play count normalised) ────────
      const prefPts = Math.round((entry.playCount / maxPlays) * 5);

      // ── Event type bonus (up to +8 pts, doesn't inflate max) ──
      const profile = EVENT_PROFILE[eventType];
      let eventBonus = 0;
      if (eventType !== 'Unknown' && entry.genre) {
        if (profile.genres.includes(entry.genre)) eventBonus += 5;
      }
      // Crowd energy → prefer high-energy tracks when crowd is hot
      if (crowdEnergy >= 70 && (entry.energy === 'High' || entry.mood === 'Party')) eventBonus += 3;
      if (crowdEnergy <= 30 && (entry.energy === 'Low' || entry.mood === 'Chill'))  eventBonus += 3;

      const breakdown: ScoreBreakdown = {
        bpm: bpmPts, key: keyPts, genre: genrePts, energy: energyPts, pref: prefPts, event: eventBonus,
      };

      const total = Math.min(100, bpmPts + keyPts + genrePts + energyPts + prefPts + eventBonus);
      const stars = Math.max(1, Math.min(5, Math.round(total / 20)));

      return { entry, matchScore: total, stars, bpmDiff, keyMatch, breakdown };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 8); // top 8
}

// ── Voice command parser ─────────────────────────────────────────────────────
// ── Auto-mix suggestion ───────────────────────────────────────────────────────
export function generateAutoMixSuggestion(
  topRec: SongRecommendation | null,
  crowdEnergy: number,
  eventType: EventType,
): string {
  const parts: string[] = [];
  if (topRec) {
    const bpmNote = topRec.bpmDiff === 'exact' ? 'BPMs already match'
      : topRec.bpmDiff !== '—' && topRec.bpmDiff !== '?'
        ? `Nudge tempo by ${topRec.bpmDiff} to sync`
        : 'Use SYNC to align BPMs';
    const keyNote = topRec.keyMatch === true ? 'harmonic mix — blend freely'
      : topRec.keyMatch === false ? 'key clash — use low-pass filter before crossfade'
      : 'no key data — EQ-blend to be safe';
    parts.push(`Load "${topRec.entry.file.name.replace(/\.[^.]+$/, '')}" → ${bpmNote} → ${keyNote}.`);
  }
  if (crowdEnergy >= 75) parts.push('🔥 Crowd is hot — drop straight into the chorus with full EQ open.');
  else if (crowdEnergy >= 50) parts.push('⚡ Energy is building — intro blend over 16 bars, then open lows.');
  else parts.push('🌊 Keep it smooth — long filter sweep, 32-bar crossfade.');
  if (eventType === 'Wedding')  parts.push('💍 Wedding tip: avoid hard drops; fade into the next song gracefully.');
  if (eventType === 'Club')     parts.push('🎉 Club tip: match the downbeat and hit the drop at bar 32.');
  if (eventType === 'Lounge')   parts.push('🍸 Lounge tip: keep BPM within ±5, let bass breathe between tracks.');
  if (eventType === 'Festival') parts.push('🎪 Festival tip: use an impact FX (air horn or siren) on the transition.');
  return parts.join('\n');
}

type VoiceCommandResult =
  | { action: 'PLAY_A' }
  | { action: 'PLAY_B' }
  | { action: 'PAUSE_A' }
  | { action: 'PAUSE_B' }
  | { action: 'SYNC' }
  | { action: 'ADD_ECHO' }
  | { action: 'ADD_REVERB' }
  | { action: 'CROSSFADE_A' }
  | { action: 'CROSSFADE_B' }
  | { action: 'LOOP_ON' }
  | { action: 'LOOP_OFF' }
  | { action: 'NEXT_TRACK' }
  | { action: 'RECOMMEND_NEXT' }
  | { action: 'FIND_SIMILAR_BPM' }
  | { action: 'SET_EVENT_CLUB' }
  | { action: 'SET_EVENT_WEDDING' }
  | { action: 'SET_EVENT_LOUNGE' }
  | { action: 'SET_EVENT_FESTIVAL' }
  | { action: 'INCREASE_BASS' }
  | { action: 'DECREASE_BASS' }
  | { action: 'APPLY_ECHO' }
  | { action: 'APPLY_REVERB' }
  | { action: 'APPLY_FILTER' }
  | { action: 'AUTO_BEAT_MATCH' }
  | { action: 'LOAD_RECOMMENDED' }
  | { action: 'START_AUTO_MIX' }
  | { action: 'UNKNOWN'; raw: string };

export function parseVoiceCommand(text: string): VoiceCommandResult {
  const t = text.toLowerCase().trim();
  if (/play\s*(deck\s*a|a\b)/.test(t)) return { action: 'PLAY_A' };
  if (/play\s*(deck\s*b|b\b)/.test(t)) return { action: 'PLAY_B' };
  if (/pause\s*(deck\s*a|a\b)/.test(t)) return { action: 'PAUSE_A' };
  if (/pause\s*(deck\s*b|b\b)/.test(t)) return { action: 'PAUSE_B' };
  if (/\bplay next|next (song|track)\b/.test(t)) return { action: 'NEXT_TRACK' };
  if (/recommend.*(next|song)|next song|what.*play next/.test(t)) return { action: 'RECOMMEND_NEXT' };
  if (/find.*(similar|same).*bpm|similar bpm|match.*bpm/.test(t)) return { action: 'FIND_SIMILAR_BPM' };
  if (/load.*(recommend|next|suggest)/.test(t)) return { action: 'LOAD_RECOMMENDED' };
  if (/auto.*mix|start.*auto|automix/.test(t)) return { action: 'START_AUTO_MIX' };
  if (/auto.*beat|beat.*match|auto sync/.test(t)) return { action: 'AUTO_BEAT_MATCH' };
  if (/increase bass|more bass|boost bass|bass up/.test(t)) return { action: 'INCREASE_BASS' };
  if (/decrease bass|less bass|cut bass|bass down/.test(t)) return { action: 'DECREASE_BASS' };
  if (/apply echo|add echo|echo on/.test(t)) return { action: 'APPLY_ECHO' };
  if (/apply reverb|add reverb|reverb on/.test(t)) return { action: 'APPLY_REVERB' };
  if (/apply filter|filter sweep|filter on/.test(t)) return { action: 'APPLY_FILTER' };
  if (/\bclub\b/.test(t) && /event|set|mode/.test(t)) return { action: 'SET_EVENT_CLUB' };
  if (/\bwedding\b/.test(t)) return { action: 'SET_EVENT_WEDDING' };
  if (/\blounge\b/.test(t)) return { action: 'SET_EVENT_LOUNGE' };
  if (/\bfestival\b/.test(t)) return { action: 'SET_EVENT_FESTIVAL' };
  if (/\bsync\b/.test(t)) return { action: 'SYNC' };
  if (/\becho\b/.test(t)) return { action: 'ADD_ECHO' };
  if (/\breverb\b/.test(t)) return { action: 'ADD_REVERB' };
  if (/\bcrossfade to a\b/.test(t)) return { action: 'CROSSFADE_A' };
  if (/\bcrossfade to b\b/.test(t)) return { action: 'CROSSFADE_B' };
  if (/\bstart loop|loop (on|start)\b/.test(t)) return { action: 'LOOP_ON' };
  if (/\bstop loop|loop (off|stop)\b/.test(t)) return { action: 'LOOP_OFF' };
  return { action: 'UNKNOWN', raw: text };
}

// ── DJ assistant chat ────────────────────────────────────────────────────────
export interface ChatMessage { role: 'user' | 'ai'; text: string; ts: number }

function djAssistantReply(
  input: string,
  ctx: {
    deckA: { bpm: number | null; key?: string; name: string };
    deckB: { bpm: number | null; key?: string; name: string };
    librarySize: number;
    topRec?: SongRecommendation | null;
    crowdEnergy?: number;
    eventType?: EventType;
  },
): string {
  const q = input.toLowerCase();

  if (/recommend|next song|what.*play|suggest/.test(q)) {
    if (ctx.topRec) {
      const rec = ctx.topRec;
      const name = rec.entry.file.name.replace(/\.[^.]+$/, '');
      return `🎉 Perfect next song: "${name}" — ${rec.matchScore}% match! ${rec.keyMatch === true ? 'Keys are harmonic ✅' : rec.keyMatch === false ? 'Key clash — use a filter sweep 🔴' : ''} ${rec.bpmDiff !== '—' && rec.bpmDiff !== '?' ? `BPM delta: ${rec.bpmDiff}` : ''}`.trim();
    }
    return 'Load a track on a deck and add more tracks to your library — I\'ll recommend the perfect next song!';
  }

  if (/similar bpm|same bpm|find.*bpm|bpm match/.test(q)) {
    if (ctx.topRec && ctx.topRec.bpmDiff === 'exact') {
      return `"${ctx.topRec.entry.file.name.replace(/\.[^.]+$/, '')}" is a perfect BPM match! ✅`;
    }
    if (ctx.topRec) {
      return `Closest BPM match: "${ctx.topRec.entry.file.name.replace(/\.[^.]+$/, '')}" (${ctx.topRec.bpmDiff}).`;
    }
    return 'Add tracks to your library and I\'ll find songs with similar BPM.';
  }

  if (/event|wedding|club|lounge|festival/.test(q)) {
    const e = ctx.eventType ?? 'Unknown';
    return e !== 'Unknown'
      ? `Event set to ${e}. I'm now boosting ${EVENT_PROFILE[e].genres.join(', ')} tracks in recommendations. ${EVENT_PROFILE[e].energy !== 'Unknown' ? `Preferred energy: ${EVENT_PROFILE[e].energy}.` : ''}`
      : 'Set an event type (Club, Wedding, Lounge, Festival) in the ⭐ Recommend tab to get event-specific suggestions!';
  }

  if (/crowd|energy meter|hype/.test(q)) {
    const e = ctx.crowdEnergy ?? 50;
    const label = e >= 75 ? '🔥 ON FIRE!' : e >= 50 ? '⚡ Building nicely' : '🌊 Warming up';
    return `Crowd energy is at ${e}% — ${label}. Adjust the meter in the ⭐ Recommend tab to get better-matched song suggestions.`;
  }

  if (/\bhow.*(loop|looping)\b/.test(q))
    return 'To loop: switch the pads to 🔵 Loop mode, then tap a pad (e.g. "1" = 1-bar loop). The deck will automatically set in/out points and activate the loop.';

  if (/\bhow.*(cue|hot cue)\b/.test(q))
    return 'Switch pads to 🔴 Hot Cue, then tap an empty pad to stamp a cue point at the current position. Tap it again to jump back there instantly. Right-click to clear it.';

  if (/\bhow.*(sync|bpm match|match bpm)\b/.test(q))
    return 'Press the SYNC button on either deck — it automatically adjusts that deck\'s tempo to match the other deck\'s BPM. You can also use the Tempo slider for fine control.';

  if (/\bhow.*(transition|mix|blend)\b/.test(q)) {
    if (ctx.deckA.bpm && ctx.deckB.bpm)
      return generateTransitionTip(ctx.deckA, ctx.deckB);
    return 'Load tracks on both decks and I\'ll give you a tailored transition tip. Generally: sync BPMs → EQ blend (cut lows on incoming track) → move crossfader over 16–32 bars.';
  }

  if (/\bhow.*(key|harmonic|camelot)\b/.test(q))
    return 'Key detection runs automatically when you load a track. Look for the Camelot code (e.g. "8B") displayed next to each track. Compatible keys are adjacent on the Camelot wheel (same number ±1, or same number different letter for relative major/minor).';

  if (/\bhow.*(sampler|pad|drum)\b/.test(q))
    return 'Switch the pad bank to 🟢 Sampler. Each of the 8 pads fires a pre-loaded sound: Kick, Snare, Clap, Hi-Hat, Air Horn, Vocal "Hey!", Laser FX, and Beat Loop. Tap away!';

  if (/\bhow.*(voice|command|speak)\b/.test(q))
    return 'Click the 🎤 Mic button in the AI panel. Say commands like: "Play Deck A", "Sync", "Apply Echo", "Increase Bass", "Load the next recommended song", "Auto Beat Match", "Start Auto Mix", or "Start loop".';

  if (/beat.?match|auto.*sync|stage.?8/.test(q))
    return 'AI Beat Match automatically syncs Deck B\'s tempo to Deck A. Click the ⚡ Auto Beat Match button or say "Auto Beat Match" to instantly align both decks.';

  if (/ai.*fx|suggest.*fx|stage.?9|auto.*effect/.test(q))
    return 'AI FX Suggestions appear in the ⭐ Recommend tab — they analyse your track position and recommend Echo, Reverb, Filter sweeps, or Delay effects in real time.';

  if (/record|recording|stage.?11/.test(q))
    return 'Open the 💿 Record tab to capture your live mix. Hit ⏺ Start to record, ⏹ Stop to save. Download your recording as a WebM audio file.';

  if (/analytic|statistic|stage.?12|performance tip/.test(q))
    return 'The 📊 Analytics tab shows your session stats: tracks played, mixes recorded, favourite genres, average BPM, most-played songs, and AI performance tips.';

  if (/\bwhat.*(fx|effects)\b/.test(q))
    return 'Switch pads to 🟣 FX for Echo, Reverb, Filter, Roll, Flanger, Stutter, Reverse, and Brake effects. These trigger synthesised audio FX bursts on the master output.';

  if (/\bbpm\b/.test(q)) {
    const bA = ctx.deckA.bpm ? ctx.deckA.bpm.toFixed(1) : 'unknown';
    const bB = ctx.deckB.bpm ? ctx.deckB.bpm.toFixed(1) : 'unknown';
    return `Deck A is at ${bA} BPM, Deck B is at ${bB} BPM. ${ctx.deckA.bpm && ctx.deckB.bpm ? (bpmCompatible(ctx.deckA.bpm, ctx.deckB.bpm) ? 'They\'re compatible — go for the mix!' : 'There\'s a BPM gap — use SYNC to align them.') : ''}`;
  }

  if (/\bkey\b/.test(q)) {
    const kA = ctx.deckA.key ?? 'not detected';
    const kB = ctx.deckB.key ?? 'not detected';
    return `Deck A key: ${kA}. Deck B key: ${kB}.`;
  }

  if (/\bhi[\s-]?hat|hihat\b/.test(q))
    return 'Hi-Hat is on Pad 4 in Sampler mode. It fires a tight closed hi-hat click. For an open hi-hat sound, trigger it in quick succession with your beat loop.';

  if (/\bhello|hi there|hey\b/.test(q))
    return `Hey! I'm your AI DJ assistant 🤖. I can help with mixing, looping, key matching, transitions, and more. Ask me anything — or use the 🎤 voice commands!`;

  if (/\bthank|thanks\b/.test(q))
    return `You're welcome! Keep the music going 🎶`;

  if (/\bhelp\b/.test(q))
    return `I can help with:
• How to loop / use hot cues
• BPM matching and SYNC
• Harmonic mixing (Camelot wheel)
• Transition tips between your two decks
• How to use the sampler pads
• FX and effects
• Voice commands
Just ask in plain English!`;

  // Default
  const count = ctx.librarySize;
  if (count > 0)
    return `You have ${count} track${count !== 1 ? 's' : ''} in your library. Load one onto a deck and I'll give you smart mixing advice! Or ask me "how do I...?" for any feature.`;

  return `I'm your AI DJ assistant — built into DeckFlow to help you mix like a pro. Try asking: "how do I loop?", "how do I sync?", or "give me transition tips".`;
}

// ── Main hook ────────────────────────────────────────────────────────────────
export interface UseAI {
  messages: ChatMessage[];
  sendMessage: (text: string) => void;
  isListening: boolean;
  startVoice: () => void;
  stopVoice: () => void;
  voiceSupported: boolean;
  lastVoiceCommand: string;
  transitionTip: string;
  playlist: LibraryEntry[];
  keyCache: Map<number, { key: string; camelot: string }>;
  analyseKey: (entry: LibraryEntry) => Promise<void>;
  recommendations: SongRecommendation[];
  // Advanced features
  crowdEnergy: number;           // 0–100
  setCrowdEnergy: (v: number) => void;
  eventType: EventType;
  setEventType: (t: EventType) => void;
  perfectNextSong: SongRecommendation | null;
  autoMixSuggestion: string;
  // Stage 8+9
  autoSync: () => string;
  suggestedFx: FxSuggestion[];
}

export function useAI(
  library: UseLibrary,
  deckA: UseDeck,
  deckB: UseDeck,
  setCrossfader: (v: number) => void,
  onVoiceAction?: (action: string) => void,
): UseAI {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'ai',
      text: `👋 Hey! I'm your AI DJ assistant. I can suggest tracks, detect keys, give transition tips, and listen to voice commands. Ask me anything!`,
      ts: Date.now(),
    },
  ]);
  const [isListening, setIsListening] = useState(false);
  const [lastVoiceCommand, setLastVoiceCommand] = useState('');
  const [keyCache, setKeyCache] = useState<Map<number, { key: string; camelot: string }>>(new Map());
  const [crowdEnergy, setCrowdEnergy] = useState(50);
  const [eventType, setEventType] = useState<EventType>('Unknown');
  const recognitionRef = useRef<SRInstance | null>(null);

  const voiceSupported = typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  type SRInstance = {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    start(): void;
    stop(): void;
    onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
    onend: (() => void) | null;
    onerror: (() => void) | null;
  };
  type SRCtor = new () => SRInstance;

  // Derived: transition tip updates whenever either deck changes BPM/key
  const deckAKey = keyCache.get(deckA.state.track ? 0 : -1);
  const deckBKey = keyCache.get(deckB.state.track ? 1 : -2);
  const transitionTip = generateTransitionTip(
    { bpm: deckA.state.bpm, key: deckAKey?.key, camelot: deckAKey?.camelot, name: deckA.state.track?.name ?? '' },
    { bpm: deckB.state.bpm, key: deckBKey?.key, camelot: deckBKey?.camelot, name: deckB.state.track?.name ?? '' },
  );

  // Playlist suggestion — resort library by compatibility with active deck
  const startBpm = deckA.state.bpm ?? deckB.state.bpm;
  const playlist = suggestPlaylist(library.entries, startBpm, keyCache);

  // Smart song recommendations — based on whichever deck has a track loaded
  const refDeck = deckA.state.track ? deckA : deckB.state.track ? deckB : null;
  const refEntry = refDeck
    ? library.entries.find((e) => e.file.name === refDeck.state.track?.name)
    : null;
  const refCamelot  = refEntry ? keyCache.get(refEntry.id)?.camelot : undefined;
  const refGenre    = refEntry?.genre;
  const refEnergy   = refEntry?.energy;
  const refMood     = refEntry?.mood;
  const excludedNames = new Set<string>([
    deckA.state.track?.name ?? '',
    deckB.state.track?.name ?? '',
  ].filter(Boolean));
  const recommendations = computeRecommendations(
    library.entries,
    refDeck?.state.bpm ?? null,
    refCamelot,
    refGenre,
    refEnergy,
    refMood,
    keyCache,
    excludedNames,
    crowdEnergy,
    eventType,
  );

  const perfectNextSong = recommendations[0] ?? null;
  const autoMixSuggestion = generateAutoMixSuggestion(
    perfectNextSong,
    crowdEnergy,
    eventType,
  );

  // Key analysis — concurrency-limited to 2 simultaneous decodes so background
  // analysis never starves the deck load AudioContext.
  const keyAnalysisActiveRef = useRef(0);
  const keyAnalysisQueueRef  = useRef<LibraryEntry[]>([]);

  const drainKeyQueue = useCallback(async () => {
    while (keyAnalysisActiveRef.current < 2 && keyAnalysisQueueRef.current.length > 0) {
      const entry = keyAnalysisQueueRef.current.shift()!;
      keyAnalysisActiveRef.current++;
      try {
        const ab  = await entry.file.arrayBuffer();
        const ac  = new AudioContext();
        const buf = await ac.decodeAudioData(ab);
        await ac.close();
        const ch0 = buf.getChannelData(0);
        const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
        const mono = new Float32Array(ch0.length);
        for (let i = 0; i < mono.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
        const result = detectKey(mono, buf.sampleRate);
        setKeyCache((prev) => {
          const next = new Map(prev);
          next.set(entry.id, result);
          return next;
        });
      } catch { /* ignore decode errors */ }
      keyAnalysisActiveRef.current--;
      drainKeyQueue();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Key analysis for a single library entry (lazy, on-demand) — public API
  const analyseKey = useCallback(async (entry: LibraryEntry) => {
    if (keyCache.has(entry.id)) return;
    if (!keyAnalysisQueueRef.current.find((e) => e.id === entry.id)) {
      keyAnalysisQueueRef.current.push(entry);
    }
    drainKeyQueue();
  }, [keyCache, drainKeyQueue]);

  // Auto-analyse key whenever new tracks appear — max 2 concurrent decodes
  useEffect(() => {
    library.entries.forEach((e) => {
      if (!keyCache.has(e.id) && !keyAnalysisQueueRef.current.find((q) => q.id === e.id)) {
        keyAnalysisQueueRef.current.push(e);
      }
    });
    drainKeyQueue();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library.entries]);

  // Send a chat message and generate AI reply
  const sendMessage = useCallback((text: string) => {
    if (!text.trim()) return;
    const userMsg: ChatMessage = { role: 'user', text: text.trim(), ts: Date.now() };
    const ctxA = deckA.state.track;
    const ctxB = deckB.state.track;
    const keyA = ctxA ? keyCache.get(ctxA as unknown as number) : undefined;
    const keyB = ctxB ? keyCache.get(ctxB as unknown as number) : undefined;
    const reply = djAssistantReply(text, {
      deckA: { bpm: deckA.state.bpm, key: keyA?.key, name: ctxA?.name ?? '' },
      deckB: { bpm: deckB.state.bpm, key: keyB?.key, name: ctxB?.name ?? '' },
      librarySize: library.entries.length,
      topRec: recommendations[0] ?? null,
      crowdEnergy,
      eventType,
    });
    const aiMsg: ChatMessage = { role: 'ai', text: reply, ts: Date.now() + 1 };
    setMessages((prev) => [...prev, userMsg, aiMsg]);
  }, [deckA.state, deckB.state, library.entries, keyCache, recommendations, crowdEnergy, eventType]);

  // Voice command handler
  const handleVoiceResult = useCallback((transcript: string) => {
    setLastVoiceCommand(transcript);
    const cmd = parseVoiceCommand(transcript);
    // Provide chat feedback
    const userMsg: ChatMessage = { role: 'user', text: `🎤 "${transcript}"`, ts: Date.now() };
    let replyText = '';
    switch (cmd.action) {
      case 'PLAY_A':    deckA.state.playing || deckA.togglePlay(); replyText = 'Playing Deck A ▶'; break;
      case 'PLAY_B':    deckB.state.playing || deckB.togglePlay(); replyText = 'Playing Deck B ▶'; break;
      case 'PAUSE_A':   deckA.state.playing && deckA.togglePlay(); replyText = 'Paused Deck A ⏸'; break;
      case 'PAUSE_B':   deckB.state.playing && deckB.togglePlay(); replyText = 'Paused Deck B ⏸'; break;
      case 'SYNC':      deckA.state.bpm && deckB.state.bpm && deckB.sync(deckA.state.bpm * deckA.state.tempo); replyText = 'Syncing Deck B to Deck A 🔄'; break;
      case 'ADD_ECHO':  onVoiceAction?.('ECHO'); replyText = 'Triggering Echo FX 🔊'; break;
      case 'ADD_REVERB': onVoiceAction?.('REVERB'); replyText = 'Triggering Reverb FX 🔊'; break;
      case 'CROSSFADE_A': setCrossfader(-1); replyText = 'Crossfader → Deck A 🎚'; break;
      case 'CROSSFADE_B': setCrossfader(1);  replyText = 'Crossfader → Deck B 🎚'; break;
      case 'LOOP_ON':   onVoiceAction?.('LOOP_ON'); replyText = 'Loop activated 🔁'; break;
      case 'LOOP_OFF':  onVoiceAction?.('LOOP_OFF'); replyText = 'Loop deactivated'; break;
      case 'NEXT_TRACK':        onVoiceAction?.('NEXT_TRACK'); replyText = 'Loading next track from library…'; break;
      case 'RECOMMEND_NEXT': {
        const top = recommendations[0];
        replyText = top
          ? `🎉 Perfect next song: "${top.entry.file.name.replace(/\.[^.]+$/, '')}" — ${top.matchScore}% match!`
          : 'Add more tracks to your library for recommendations.';
        break;
      }
      case 'FIND_SIMILAR_BPM': {
        const bpmMatch = recommendations.find((r) => r.bpmDiff === 'exact') ?? recommendations[0];
        replyText = bpmMatch
          ? `🎧 Closest BPM match: "${bpmMatch.entry.file.name.replace(/\.[^.]+$/, '')}" (${bpmMatch.bpmDiff})`
          : 'No BPM data yet — tracks will be analysed when loaded.';
        break;
      }
      case 'LOAD_RECOMMENDED': {
        const top = recommendations[0];
        if (top) { onVoiceAction?.('LOAD_REC:' + top.entry.id); replyText = `Loading "${top.entry.file.name.replace(/\.[^.]+$/, '')}"…`; }
        else replyText = 'No recommendations yet — add tracks to your library first.';
        break;
      }
      case 'AUTO_BEAT_MATCH': {
        const syncInfo = getAutoSyncAction(
          { bpm: deckA.state.bpm, tempo: deckA.state.tempo },
          { bpm: deckB.state.bpm, tempo: deckB.state.tempo },
        );
        if (syncInfo.syncB && syncInfo.targetBpm !== null) deckB.sync(syncInfo.targetBpm);
        replyText = syncInfo.note;
        break;
      }
      case 'INCREASE_BASS':  { const active = deckB.state.playing && !deckA.state.playing ? deckB : deckA; active.setEq('eqLow', Math.min(12, (active.state.eqLow ?? 0) + 3)); replyText = '🔊 Bass boosted +3dB'; break; }
      case 'DECREASE_BASS':  { const active = deckB.state.playing && !deckA.state.playing ? deckB : deckA; active.setEq('eqLow', Math.max(-12, (active.state.eqLow ?? 0) - 3)); replyText = '🔇 Bass cut -3dB'; break; }
      case 'APPLY_ECHO':    onVoiceAction?.('ECHO');   replyText = '🔊 Echo applied!'; break;
      case 'APPLY_REVERB':  onVoiceAction?.('REVERB'); replyText = '🔊 Reverb applied!'; break;
      case 'APPLY_FILTER':  onVoiceAction?.('FILTER'); replyText = '🎛 Filter sweep triggered!'; break;
      case 'START_AUTO_MIX': {
        const syncInfo = getAutoSyncAction(
          { bpm: deckA.state.bpm, tempo: deckA.state.tempo },
          { bpm: deckB.state.bpm, tempo: deckB.state.tempo },
        );
        if (syncInfo.syncB && syncInfo.targetBpm !== null) deckB.sync(syncInfo.targetBpm);
        setCrossfader(0);
        replyText = `🎚 Auto Mix started — ${syncInfo.note} Crossfader centred.`;
        break;
      }
      case 'SET_EVENT_CLUB':    setEventType('Club');    replyText = '🎉 Event set to Club — boosting high-energy tracks!'; break;
      case 'SET_EVENT_WEDDING': setEventType('Wedding'); replyText = '💍 Event set to Wedding — smooth romantic vibes prioritised.'; break;
      case 'SET_EVENT_LOUNGE':  setEventType('Lounge');  replyText = '🍸 Event set to Lounge — chill, low-energy tracks boosted.'; break;
      case 'SET_EVENT_FESTIVAL':setEventType('Festival');replyText = '🎪 Event set to Festival — high-energy anthems at the top!'; break;
      default: replyText = `I heard "${transcript}" but didn't recognise that command. Try: "Play Deck A", "Auto Beat Match", "Increase Bass", "Apply Echo", "Load recommended", "Start Auto Mix".`;
    }
    const aiMsg: ChatMessage = { role: 'ai', text: replyText, ts: Date.now() + 1 };
    setMessages((prev) => [...prev, userMsg, aiMsg]);
  }, [deckA, deckB, setCrossfader, onVoiceAction, recommendations, setEventType]);

  const startVoice = useCallback(() => {
    if (!voiceSupported) return;
    const win = window as unknown as Record<string, unknown>;
    const SR = (win.SpeechRecognition ?? win.webkitSpeechRecognition) as SRCtor;
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      const transcript = e.results[0][0].transcript;
      handleVoiceResult(transcript);
    };
    rec.onend = () => setIsListening(false);
    rec.onerror = () => setIsListening(false);
    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
  }, [voiceSupported, handleVoiceResult]);

  const stopVoice = useCallback(() => {
    recognitionRef.current?.stop();
    setIsListening(false);
  }, []);

  // Stage 8: autoSync — syncs Deck B to Deck A and returns a status message
  const autoSync = useCallback((): string => {
    const info = getAutoSyncAction(
      { bpm: deckA.state.bpm, tempo: deckA.state.tempo },
      { bpm: deckB.state.bpm, tempo: deckB.state.tempo },
    );
    if (info.syncB && info.targetBpm !== null) deckB.sync(info.targetBpm);
    return info.note;
  }, [deckA.state.bpm, deckA.state.tempo, deckB]);

  // Stage 9: live FX suggestions based on current deck state
  const suggestedFx = suggestFx(
    { bpm: deckA.state.bpm, playing: deckA.state.playing, position: 0.5, filterCutoff: deckA.state.filterCutoff, name: deckA.state.track?.name ?? '' },
    { bpm: deckB.state.bpm, playing: deckB.state.playing, position: 0.5, name: deckB.state.track?.name ?? '' },
  );

  return {
    messages, sendMessage,
    isListening, startVoice, stopVoice, voiceSupported,
    lastVoiceCommand, transitionTip, playlist, keyCache, analyseKey,
    recommendations,
    crowdEnergy, setCrowdEnergy,
    eventType, setEventType,
    perfectNextSong, autoMixSuggestion,
    autoSync, suggestedFx,
  };
}
