/**
 * gen-sounds.mjs — generates 8 synthesised WAV files into public/assets/sounds/
 * Run with: node scripts/gen-sounds.mjs
 */
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

const OUT_DIR = join(process.cwd(), 'public', 'assets', 'sounds');
mkdirSync(OUT_DIR, { recursive: true });

const SR = 44100; // sample rate

/** Encode a Float32Array of mono samples into a WAV Buffer */
function encodeWav(samples) {
  const numSamples = samples.length;
  const byteCount = numSamples * 2;            // 16-bit PCM
  const buf = Buffer.alloc(44 + byteCount);
  // RIFF header
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + byteCount, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);                   // chunk size
  buf.writeUInt16LE(1, 20);                    // PCM
  buf.writeUInt16LE(1, 22);                    // mono
  buf.writeUInt32LE(SR, 24);                   // sample rate
  buf.writeUInt32LE(SR * 2, 28);              // byte rate
  buf.writeUInt16LE(2, 32);                    // block align
  buf.writeUInt16LE(16, 34);                   // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(byteCount, 40);
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

function save(name, samples) {
  writeFileSync(join(OUT_DIR, name), encodeWav(samples));
  console.log(`  ✓ ${name}  (${samples.length} frames)`);
}

/** Linear envelope: attack → sustain → release */
function env(len, attack, release) {
  return Array.from({ length: len }, (_, i) => {
    if (i < attack) return i / attack;
    if (i > len - release) return (len - i) / release;
    return 1;
  });
}

// ── KICK ─────────────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.45);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const freq = 160 * Math.exp(-t * 20) + 40;
    const e = Math.exp(-t * 10);
    samples[i] = Math.sin(2 * Math.PI * freq * t) * e * 1.1;
  }
  save('kick.wav', samples);
}

// ── SNARE ─────────────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.25);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const e = Math.exp(-t * 18);
    // tonal body
    const tone = Math.sin(2 * Math.PI * 180 * t) * e * 0.6;
    // noise snap
    const noise = (Math.random() * 2 - 1) * e * 0.8;
    samples[i] = tone + noise;
  }
  save('snare.wav', samples);
}

// ── CLAP ──────────────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.22);
  const samples = new Float32Array(len);
  const bursts = [0, Math.floor(SR * 0.01), Math.floor(SR * 0.022)];
  for (const offset of bursts) {
    for (let i = 0; i < Math.ceil(SR * 0.065); i++) {
      const idx = offset + i;
      if (idx >= len) break;
      const t = i / SR;
      const e = Math.exp(-t * 40);
      // bandpass-ish by mixing two noise bands
      const noise = (Math.random() * 2 - 1) * e;
      samples[idx] += noise * 0.7;
    }
  }
  save('clap.wav', samples);
}

// ── HI-HAT ────────────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.10);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const e = Math.exp(-t * 55);
    // high-freq noise
    const noise = (Math.random() * 2 - 1) * e;
    samples[i] = noise * 0.55;
  }
  save('hihat.wav', samples);
}

// ── AIR HORN ──────────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 1.0);
  const samples = new Float32Array(len);
  const freqs = [233, 311, 466]; // Bb3 Eb4 Bb4
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const e = t < 0.6 ? 1 : Math.exp(-(t - 0.6) * 8);
    let s = 0;
    for (const f of freqs) {
      // sawtooth = sum of harmonics
      for (let h = 1; h <= 6; h++) {
        s += (Math.sin(2 * Math.PI * f * h * t) / h) * (2 / Math.PI);
      }
    }
    samples[i] = (s / freqs.length) * e * 0.28;
  }
  save('airhorn.wav', samples);
}

// ── VOCAL "HEY!" ──────────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.32);
  const samples = new Float32Array(len);
  // Simple formant synthesis: sawtooth source + two resonant peaks
  let phase = 0;
  const fundamental = 130;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const e = Math.exp(-t * 14);
    // sawtooth
    phase = (phase + fundamental / SR) % 1;
    let saw = 0;
    for (let h = 1; h <= 8; h++) {
      saw += Math.sin(2 * Math.PI * h * phase) / h;
    }
    saw *= 2 / Math.PI;
    samples[i] = saw * e * 0.75;
  }
  save('vocal.wav', samples);
}

// ── LASER / RISER FX ─────────────────────────────────────────────────────────
{
  const len = Math.ceil(SR * 0.28);
  const samples = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const freq = 1800 * Math.exp(-t * 15) + 80;
    const e = Math.exp(-t * 14);
    let s = 0;
    for (let h = 1; h <= 4; h++) {
      s += (Math.sin(2 * Math.PI * freq * h * t) / h);
    }
    samples[i] = s * e * 0.35;
  }
  save('laser.wav', samples);
}

// ── BEAT LOOP ─────────────────────────────────────────────────────────────────
{
  const bpm = 128;
  const barLen = (4 * 60) / bpm;       // one bar in seconds
  const len = Math.ceil(SR * barLen);
  const samples = new Float32Array(len);

  // 4 kick hits on beats
  const beatSec = 60 / bpm;
  for (let beat = 0; beat < 4; beat++) {
    const start = Math.floor(beat * beatSec * SR);
    for (let i = 0; i < Math.ceil(SR * 0.35); i++) {
      const idx = start + i;
      if (idx >= len) break;
      const t = i / SR;
      const freq = 160 * Math.exp(-t * 20) + 40;
      const e = Math.exp(-t * 10);
      samples[idx] += Math.sin(2 * Math.PI * freq * t) * e * 0.9;
    }
  }

  // 8 hi-hats on 8th notes
  for (let ht = 0; ht < 8; ht++) {
    const start = Math.floor((ht * beatSec / 2) * SR);
    for (let i = 0; i < Math.ceil(SR * 0.055); i++) {
      const idx = start + i;
      if (idx >= len) break;
      const t = i / SR;
      const e = Math.exp(-t * 55);
      samples[idx] += (Math.random() * 2 - 1) * e * 0.35;
    }
  }

  // Clamp
  for (let i = 0; i < len; i++) {
    samples[i] = Math.max(-1, Math.min(1, samples[i]));
  }

  save('beatloop.wav', samples);
}

console.log('\nDone! All 8 WAV files written to public/assets/sounds/');
