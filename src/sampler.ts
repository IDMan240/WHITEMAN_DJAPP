// sampler.ts — 8-pad sample bank.
// Primary: loads WAV files from /assets/sounds/*.wav via the Web Audio API.
// Fallback: fully synthesised sound for every pad if file loading fails.

let _ctx: AudioContext | null = null;

function ctx(): AudioContext {
  if (!_ctx) _ctx = new AudioContext();
  if (_ctx.state === 'suspended') _ctx.resume();
  return _ctx;
}

/** Connect a chain of nodes, return the last one. */
function chain(...nodes: AudioNode[]): AudioNode {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}

function noise(ac: AudioContext, dur: number): AudioBufferSourceNode {
  const frames = Math.ceil(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, frames, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  return src;
}

// ─── Synth fallbacks ─────────────────────────────────────────

function synthKick(ac: AudioContext) {
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(40, now + 0.08);
  gain.gain.setValueAtTime(1.2, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
  chain(osc, gain, ac.destination);
  osc.start(now); osc.stop(now + 0.4);
}

function synthSnare(ac: AudioContext) {
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const oscGain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(200, now);
  osc.frequency.exponentialRampToValueAtTime(100, now + 0.1);
  oscGain.gain.setValueAtTime(0.7, now);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  chain(osc, oscGain, ac.destination);
  osc.start(now); osc.stop(now + 0.15);
  const n = noise(ac, 0.18);
  const nf = ac.createBiquadFilter();
  nf.type = 'highpass'; nf.frequency.value = 2000;
  const ng = ac.createGain();
  ng.gain.setValueAtTime(0.9, now);
  ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  chain(n, nf, ng, ac.destination);
  n.start(now); n.stop(now + 0.2);
}

function synthClap(ac: AudioContext) {
  const now = ac.currentTime;
  [0, 0.01, 0.022].forEach((offset) => {
    const n = noise(ac, 0.06);
    const f = ac.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 0.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(1, now + offset);
    g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
    chain(n, f, g, ac.destination);
    n.start(now + offset); n.stop(now + offset + 0.08);
  });
}

function synthHihat(ac: AudioContext) {
  const now = ac.currentTime;
  const n = noise(ac, 0.08);
  const f = ac.createBiquadFilter();
  f.type = 'highpass'; f.frequency.value = 7000;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.6, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  chain(n, f, g, ac.destination);
  n.start(now); n.stop(now + 0.09);
}

function synthAirHorn(ac: AudioContext) {
  const now = ac.currentTime;
  const freqs = [233, 311, 466];
  freqs.forEach((freq) => {
    const osc = ac.createOscillator();
    const dist = ac.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = (Math.PI + 200) * x / (Math.PI + 200 * Math.abs(x));
    }
    dist.curve = curve;
    const gain = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.setValueAtTime(0.35, now + 0.6);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    chain(osc, dist, gain, ac.destination);
    osc.start(now); osc.stop(now + 1.0);
  });
}

function synthVocal(ac: AudioContext) {
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const f1 = ac.createBiquadFilter();
  const f2 = ac.createBiquadFilter();
  const gain = ac.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(130, now);
  osc.frequency.exponentialRampToValueAtTime(110, now + 0.15);
  f1.type = 'bandpass'; f1.frequency.value = 730; f1.Q.value = 5;
  f2.type = 'bandpass'; f2.frequency.value = 1090; f2.Q.value = 8;
  gain.gain.setValueAtTime(0.8, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  osc.connect(f1); osc.connect(f2);
  f1.connect(gain); f2.connect(gain);
  gain.connect(ac.destination);
  osc.start(now); osc.stop(now + 0.3);
}

function synthLaser(ac: AudioContext) {
  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(1800, now);
  osc.frequency.exponentialRampToValueAtTime(80, now + 0.18);
  gain.gain.setValueAtTime(0.7, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
  chain(osc, gain, ac.destination);
  osc.start(now); osc.stop(now + 0.25);
}

function synthBeatLoop(ac: AudioContext) {
  const now = ac.currentTime;
  [0, 0.25, 0.5, 0.75].forEach((t) => {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now + t);
    osc.frequency.exponentialRampToValueAtTime(40, now + t + 0.08);
    g.gain.setValueAtTime(1.0, now + t);
    g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.3);
    chain(osc, g, ac.destination);
    osc.start(now + t); osc.stop(now + t + 0.35);
  });
  [0.125, 0.375, 0.625, 0.875].forEach((t) => {
    const nb = noise(ac, 0.06);
    const f = ac.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 8000;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.35, now + t);
    g.gain.exponentialRampToValueAtTime(0.001, now + t + 0.05);
    chain(nb, f, g, ac.destination);
    nb.start(now + t); nb.stop(now + t + 0.07);
  });
}

// ─── File-based sample cache ─────────────────────────────────

const SOUND_FILES: Record<SamplerPad, string> = {
  'Kick':     '/assets/sounds/kick.wav',
  'Snare':    '/assets/sounds/snare.wav',
  'Clap':     '/assets/sounds/clap.wav',
  'Hi-Hat':   '/assets/sounds/hihat.wav',
  'Air Horn': '/assets/sounds/airhorn.wav',
  'Vocal':    '/assets/sounds/vocal.wav',
  'FX':       '/assets/sounds/laser.wav',
  'Loop':     '/assets/sounds/beatloop.wav',
};

const _bufferCache = new Map<SamplerPad, AudioBuffer | null>();

/** Pre-fetch all sample files into the Web Audio buffer cache. */
export async function preloadSamples(): Promise<void> {
  const ac = ctx();
  await Promise.all(
    (Object.entries(SOUND_FILES) as [SamplerPad, string][]).map(async ([pad, url]) => {
      if (_bufferCache.has(pad)) return;
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arrayBuf = await res.arrayBuffer();
        const audioBuf = await ac.decodeAudioData(arrayBuf);
        _bufferCache.set(pad, audioBuf);
      } catch {
        // Mark as unavailable — synth fallback will be used
        _bufferCache.set(pad, null);
      }
    })
  );
}

/** Play from cache, or synthesise if unavailable. */
function playFileOrFallback(pad: SamplerPad, synthFn: (ac: AudioContext) => void) {
  const ac = ctx();
  const buf = _bufferCache.get(pad);
  if (buf) {
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.start();
  } else {
    synthFn(ac);
  }
}

// ─── Keyboard / pitched hits ─────────────────────────────────

/** Play a pitched melodic hit at the given MIDI note number */
export function playNote(midiNote: number) {
  const ac = ctx();
  const now = ac.currentTime;
  const freq = 440 * Math.pow(2, (midiNote - 69) / 12);
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.7, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
  chain(osc, gain, ac.destination);
  osc.start(now); osc.stop(now + 0.9);
}

// ─── Pad FX — applied to the main AudioContext ───────────────

/** Trigger a brief stutter/effect on the master output */
export function triggerPadFx(fxName: string, mainCtx?: AudioContext) {
  const ac = mainCtx ?? ctx();
  const now = ac.currentTime;

  if (fxName === 'Echo') {
    const osc = ac.createOscillator();
    const delay = ac.createDelay(1.0);
    const fb = ac.createGain();
    const gain = ac.createGain();
    delay.delayTime.value = 0.22;
    fb.gain.value = 0.55;
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
    osc.type = 'sine'; osc.frequency.value = 880;
    osc.connect(delay); delay.connect(fb); fb.connect(delay);
    delay.connect(gain); gain.connect(ac.destination);
    osc.start(now); osc.stop(now + 0.05);
    return;
  }
  if (fxName === 'Reverse') {
    const n = noise(ac, 0.5);
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(6000, now);
    f.frequency.exponentialRampToValueAtTime(300, now + 0.4);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.8, now + 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    chain(n, f, g, ac.destination);
    n.start(now); n.stop(now + 0.55);
    return;
  }
  const n = noise(ac, 0.12);
  const f = ac.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = 800;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.4, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  chain(n, f, g, ac.destination);
  n.start(now); n.stop(now + 0.14);
}

// ─── Main sampler trigger ────────────────────────────────────

export type SamplerPad =
  | 'Kick' | 'Snare' | 'Clap' | 'Hi-Hat'
  | 'Air Horn' | 'Vocal' | 'FX' | 'Loop';

export const SAMPLER_PADS: SamplerPad[] = [
  'Kick', 'Snare', 'Clap', 'Hi-Hat',
  'Air Horn', 'Vocal', 'FX', 'Loop',
];

export function triggerSampler(pad: SamplerPad) {
  switch (pad) {
    case 'Kick':     playFileOrFallback('Kick',     synthKick);     break;
    case 'Snare':    playFileOrFallback('Snare',    synthSnare);    break;
    case 'Clap':     playFileOrFallback('Clap',     synthClap);     break;
    case 'Hi-Hat':   playFileOrFallback('Hi-Hat',   synthHihat);    break;
    case 'Air Horn': playFileOrFallback('Air Horn', synthAirHorn);  break;
    case 'Vocal':    playFileOrFallback('Vocal',    synthVocal);    break;
    case 'FX':       playFileOrFallback('FX',       synthLaser);    break;
    case 'Loop':     playFileOrFallback('Loop',     synthBeatLoop); break;
  }
}
