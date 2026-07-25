/**
 * padEngine.ts — Low-latency pad sampler engine.
 *
 * Design goals:
 *  • Sub-20 ms playback start (AudioContext stays resumed after first gesture)
 *  • Unlimited polyphony — multiple pads can play simultaneously
 *  • Per-pad GainNode for volume control
 *  • Loop mode — AudioBufferSourceNode.loop = true
 *  • One-shot mode — node stops naturally at end of buffer
 *  • File-based: loads .wav / .mp3 / .ogg from /assets/pads/<bank>/<file>
 *  • Synth fallback when no file is loaded (so every pad is playable)
 */

// ─── Shared AudioContext ─────────────────────────────────────────────────────

let _ctx: AudioContext | null = null;

export function getPadAudioContext(): AudioContext {
  if (!_ctx) _ctx = new AudioContext();
  if (_ctx.state === 'suspended') _ctx.resume();
  return _ctx;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export type PadPlayMode = 'oneshot' | 'loop';

export interface PadSample {
  /** Display name shown on the pad (defaults to filename without extension) */
  name: string;
  /** Public URL — e.g. /assets/pads/drums/kick.wav */
  url: string;
}

export interface PadSlot {
  id: string;           // unique: "<bankId>-<padIndex>"
  label: string;        // user-visible name
  sample: PadSample | null;
  volume: number;       // 0–1
  mode: PadPlayMode;
  color: string;        // CSS colour
  buffer: AudioBuffer | null;
  loading: boolean;
  error: string | null;
}

// ─── Buffer cache ─────────────────────────────────────────────────────────────

const _bufCache = new Map<string, AudioBuffer>();
const _loading = new Set<string>();

export async function loadBuffer(url: string): Promise<AudioBuffer | null> {
  if (_bufCache.has(url)) return _bufCache.get(url)!;
  if (_loading.has(url)) {
    // Wait until it's loaded
    return new Promise((resolve) => {
      const check = () => {
        if (_bufCache.has(url)) return resolve(_bufCache.get(url)!);
        if (!_loading.has(url)) return resolve(null);
        setTimeout(check, 20);
      };
      check();
    });
  }
  _loading.add(url);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ab = await res.arrayBuffer();
    const ac = getPadAudioContext();
    const buf = await ac.decodeAudioData(ab);
    _bufCache.set(url, buf);
    return buf;
  } catch {
    return null;
  } finally {
    _loading.delete(url);
  }
}

// ─── Active source registry (for stop) ───────────────────────────────────────

const _activeSources = new Map<string, AudioBufferSourceNode[]>();

function registerSource(padId: string, src: AudioBufferSourceNode) {
  const list = _activeSources.get(padId) ?? [];
  list.push(src);
  _activeSources.set(padId, list);
  src.addEventListener('ended', () => {
    const l = _activeSources.get(padId);
    if (l) {
      const idx = l.indexOf(src);
      if (idx !== -1) l.splice(idx, 1);
    }
  });
}

export function stopPad(padId: string) {
  const list = _activeSources.get(padId);
  if (!list) return;
  const copy = [...list];
  copy.forEach((src) => {
    try { src.stop(); } catch { /* already stopped */ }
  });
  _activeSources.delete(padId);
}

// ─── Synth fallbacks (so pads work without audio files) ──────────────────────

function _chain(_ac: AudioContext, ...nodes: AudioNode[]) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}

function _noise(ac: AudioContext, dur: number): AudioBufferSourceNode {
  const frames = Math.ceil(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, frames, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  return src;
}

const SYNTH_FALLBACKS: Record<string, (ac: AudioContext, dest: AudioNode) => void> = {
  drums(ac, dest) {
    const now = ac.currentTime;
    const osc = ac.createOscillator(); const g = ac.createGain();
    osc.type = 'sine'; osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.08);
    g.gain.setValueAtTime(1.2, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    _chain(ac, osc, g, dest); osc.start(now); osc.stop(now + 0.4);
  },
  percussion(ac, dest) {
    const now = ac.currentTime;
    const n = _noise(ac, 0.08); const f = ac.createBiquadFilter(); const g = ac.createGain();
    f.type = 'bandpass'; f.frequency.value = 600;
    g.gain.setValueAtTime(0.8, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    _chain(ac, n, f, g, dest); n.start(now); n.stop(now + 0.1);
  },
  afrobeat(ac, dest) {
    const now = ac.currentTime;
    [0, 0.12, 0.24].forEach((t) => {
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = 'triangle'; osc.frequency.value = 220 + t * 100;
      g.gain.setValueAtTime(0.6, now + t); g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.09);
      _chain(ac, osc, g, dest); osc.start(now + t); osc.stop(now + t + 0.1);
    });
  },
  fx(ac, dest) {
    const now = ac.currentTime;
    const osc = ac.createOscillator(); const g = ac.createGain();
    osc.type = 'sawtooth'; osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.2);
    g.gain.setValueAtTime(0.7, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    _chain(ac, osc, g, dest); osc.start(now); osc.stop(now + 0.25);
  },
  vocals(ac, dest) {
    const now = ac.currentTime;
    const osc = ac.createOscillator(); const f = ac.createBiquadFilter(); const g = ac.createGain();
    osc.type = 'sawtooth'; osc.frequency.value = 130;
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 6;
    g.gain.setValueAtTime(0.75, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    _chain(ac, osc, f, g, dest); osc.start(now); osc.stop(now + 0.3);
  },
  musical(ac, dest) {
    const now = ac.currentTime;
    [0, 4, 7].forEach((semi) => {
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = 'triangle'; osc.frequency.value = 261.63 * Math.pow(2, semi / 12);
      g.gain.setValueAtTime(0.4, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      _chain(ac, osc, g, dest); osc.start(now); osc.stop(now + 0.55);
    });
  },
  loops(ac, dest) {
    const now = ac.currentTime;
    [0, 0.25, 0.5, 0.75].forEach((t) => {
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = 'sine'; osc.frequency.setValueAtTime(160, now + t);
      osc.frequency.exponentialRampToValueAtTime(40, now + t + 0.08);
      g.gain.setValueAtTime(1.0, now + t); g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.3);
      _chain(ac, osc, g, dest); osc.start(now + t); osc.stop(now + t + 0.35);
    });
  },
  custom(ac, dest) {
    const now = ac.currentTime;
    const freqs = [233, 311, 466];
    freqs.forEach((freq) => {
      const osc = ac.createOscillator(); const g = ac.createGain();
      osc.type = 'sawtooth'; osc.frequency.value = freq;
      g.gain.setValueAtTime(0.3, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      _chain(ac, osc, g, dest); osc.start(now); osc.stop(now + 0.9);
    });
  },
};

// ─── Trigger ─────────────────────────────────────────────────────────────────

export function triggerPad(slot: PadSlot): void {
  const ac = getPadAudioContext();
  const gainNode = ac.createGain();
  gainNode.gain.value = Math.max(0, Math.min(1, slot.volume));
  gainNode.connect(ac.destination);

  if (slot.buffer) {
    // Stop existing loop if re-triggering in loop mode
    if (slot.mode === 'loop') {
      const existing = _activeSources.get(slot.id);
      if (existing && existing.length > 0) {
        stopPad(slot.id);
        return; // toggle off
      }
    }
    const src = ac.createBufferSource();
    src.buffer = slot.buffer;
    src.loop = slot.mode === 'loop';
    src.connect(gainNode);
    registerSource(slot.id, src);
    src.start();
  } else {
    // Synth fallback based on bank name embedded in padId
    const bankKey = slot.id.split('-')[0] as string;
    const fn = SYNTH_FALLBACKS[bankKey] ?? SYNTH_FALLBACKS.drums;
    fn(ac, gainNode);
  }
}
