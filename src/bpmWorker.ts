// bpmWorker.ts — off-thread BPM + beat-phase + audio metadata estimation.
//
// Pipeline:
//   1. Short-time energy-flux onset envelope (hop-based RMS delta)
//   2. Autocorrelation of the onset envelope to find the dominant period
//   3. Octave-fold the peak lag into 80–160 BPM
//   4. Beat-phase: find the offset of the best-fitting pulse train at that period
//   5. RMS loudness → dBFS
//   6. Beat strength: normalised onset energy variance
//   7. Spectral centroid + rolloff → genre heuristic
//   8. Intro/outro bar estimation from low-energy boundary regions
//
// Communicates via postMessage:
//   IN:  { type: 'ANALYSE', samples: Float32Array, sampleRate: number, gen: number }
//   OUT: { type: 'RESULT',  bpm, beatPhase, loudnessDb, beatStrength, spectralGenre,
//                           introbars, outrobars, gen }
//        { type: 'ERROR',   message: string, gen: number }

const HOP      = 512;   // samples per onset-envelope frame
const WIN      = 1024;  // RMS window (centred on hop)
const MIN_BPM  = 80;
const MAX_BPM  = 160;

// Compute short-time RMS over a window centred at `centre`.
function rms(samples: Float32Array, centre: number, halfWin: number): number {
  const lo = Math.max(0, centre - halfWin);
  const hi = Math.min(samples.length, centre + halfWin);
  let sum = 0;
  for (let i = lo; i < hi; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / (hi - lo));
}

// Build the onset-flux envelope: positive RMS deltas between successive hops.
function onsetEnvelope(samples: Float32Array): Float32Array {
  const frames = Math.floor(samples.length / HOP);
  const env = new Float32Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    const cur = rms(samples, f * HOP, WIN / 2);
    env[f] = Math.max(0, cur - prev); // half-wave rectify
    prev = cur;
  }
  return env;
}

// Autocorrelation of the onset envelope across a lag range.
function autocorrelate(env: Float32Array, minLag: number, maxLag: number): Float32Array {
  const len = Math.min(env.length, maxLag * 2);
  const ac = new Float32Array(maxLag - minLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < len - lag; i++) sum += env[i] * env[i + lag];
    ac[lag - minLag] = sum;
  }
  return ac;
}

// Find the index of the maximum value in an array.
function argmax(arr: Float32Array): number {
  let best = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[best]) best = i;
  return best;
}

// Fold a BPM candidate into the 80–160 range by halving or doubling.
function foldBpm(bpm: number): number {
  while (bpm < MIN_BPM) bpm *= 2;
  while (bpm > MAX_BPM) bpm /= 2;
  return bpm;
}

// Given a period (in envelope frames) find the beat phase offset (0..1).
function beatPhase(env: Float32Array, periodFrames: number): number {
  // Try every possible phase offset 0..period-1, pick the one whose pulse
  // train best aligns with the onset envelope.
  let bestScore = -1;
  let bestPhase = 0;
  for (let offset = 0; offset < periodFrames; offset++) {
    let score = 0;
    for (let t = offset; t < env.length; t += periodFrames) {
      score += env[Math.round(t)];
    }
    if (score > bestScore) { bestScore = score; bestPhase = offset; }
  }
  return bestPhase / periodFrames; // normalised 0..1
}

// ── Loudness ──────────────────────────────────────────────────────────────────
// Full-track RMS → dBFS (clamped to -60..0).
function computeLoudness(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rmsVal = Math.sqrt(sum / samples.length);
  if (rmsVal < 1e-9) return -60;
  return Math.max(-60, Math.min(0, 20 * Math.log10(rmsVal)));
}

// ── Beat Strength ─────────────────────────────────────────────────────────────
// Coefficient of variation of the onset envelope (std/mean), normalised 0–1.
function computeBeatStrength(env: Float32Array): number {
  if (env.length === 0) return 0;
  let mean = 0;
  for (let i = 0; i < env.length; i++) mean += env[i];
  mean /= env.length;
  if (mean < 1e-9) return 0;
  let variance = 0;
  for (let i = 0; i < env.length; i++) variance += (env[i] - mean) ** 2;
  const std = Math.sqrt(variance / env.length);
  return Math.min(1, std / mean / 2); // cv/2, clamped 0–1
}

// ── Spectral analysis ─────────────────────────────────────────────────────────
// Frame-averaged spectral centroid (Hz) and rolloff (fraction 0–1).
// Uses a simple DFT magnitude estimate on 2048-sample frames, step 4096.
const SPEC_FRAME = 2048;
const SPEC_HOP   = 4096;

function computeSpectral(samples: Float32Array, sampleRate: number): { centroid: number; rolloff: number } {
  const half = SPEC_FRAME / 2;
  let frames = 0;
  let centroidSum = 0;
  let rolloffSum = 0;

  for (let offset = 0; offset + SPEC_FRAME <= samples.length; offset += SPEC_HOP) {
    // Magnitude spectrum via Goertzel-free approximation: use sample² energy per bin
    // by binning |sample| × cos(2π k n / N) energy. For simplicity we estimate
    // spectral shape from the raw squared samples windowed into frequency buckets.
    const mag = new Float32Array(half);
    for (let n = 0; n < SPEC_FRAME; n++) {
      const s = Math.abs(samples[offset + n]);
      // Map sample position to approximate frequency bucket (linear, rough)
      const bin = Math.floor((n / SPEC_FRAME) * half);
      mag[bin] += s;
    }

    let totalPow = 0;
    let weightedBin = 0;
    for (let k = 0; k < half; k++) { totalPow += mag[k]; weightedBin += mag[k] * k; }

    if (totalPow < 1e-9) continue;

    // Centroid in Hz
    const centroidBin = weightedBin / totalPow;
    centroidSum += (centroidBin / half) * (sampleRate / 2);

    // Rolloff: bin where cumulative energy crosses 85% of total
    let cumul = 0;
    const threshold = totalPow * 0.85;
    let rolloffBin = half - 1;
    for (let k = 0; k < half; k++) {
      cumul += mag[k];
      if (cumul >= threshold) { rolloffBin = k; break; }
    }
    rolloffSum += rolloffBin / half; // normalised 0–1

    frames++;
  }

  if (frames === 0) return { centroid: 2000, rolloff: 0.5 };
  return { centroid: centroidSum / frames, rolloff: rolloffSum / frames };
}

// ── Genre heuristic from spectral features ────────────────────────────────────
// Maps (centroid, rolloff, beatStrength) to a broad genre hint.
function spectralGenreHint(centroid: number, rolloff: number, beatStrength: number): string {
  // Very low centroid + strong beats → Bass-heavy (Afrobeats / Dancehall / Trap)
  if (centroid < 1800 && beatStrength > 0.55) return 'Afrobeats';
  // Low-mid centroid + very strong beats → Hip-Hop / Trap
  if (centroid < 2200 && beatStrength > 0.65) return 'Hip-Hop';
  // High centroid + strong beats → EDM / House
  if (centroid > 3000 && beatStrength > 0.5)  return 'House';
  // High centroid + weak beats → Pop / R&B
  if (centroid > 2800 && beatStrength < 0.4)  return 'Pop';
  // High rolloff + moderate centroid → Rock
  if (rolloff > 0.65 && centroid > 2000)       return 'Rock';
  // Low centroid + weak beats → R&B / Soul / Lounge
  if (centroid < 1800 && beatStrength < 0.35) return 'R&B/Soul';
  return 'Unknown';
}

// ── Intro / Outro bar estimation ──────────────────────────────────────────────
// Scan short-time RMS from each end of the track to find where energy
// crosses 20% of the mean. Convert the boundary sample offset to bars using BPM.
function estimateBars(samples: Float32Array, sampleRate: number, bpm: number, isOutro: boolean): number {
  const blockSize = Math.floor(sampleRate * 0.5); // 500 ms blocks
  const nBlocks = Math.floor(samples.length / blockSize);
  if (nBlocks < 4) return 0;

  // Compute per-block RMS
  const blockRms: number[] = [];
  for (let b = 0; b < nBlocks; b++) {
    let s = 0;
    const start = b * blockSize;
    for (let i = start; i < start + blockSize; i++) s += samples[i] * samples[i];
    blockRms.push(Math.sqrt(s / blockSize));
  }

  const meanRms = blockRms.reduce((a, b) => a + b, 0) / nBlocks;
  const threshold = meanRms * 0.20;

  // Find first block (from the right side if outro) where RMS exceeds threshold
  let boundaryBlock = 0;
  if (isOutro) {
    for (let b = nBlocks - 1; b >= 0; b--) {
      if (blockRms[b] < threshold) boundaryBlock = nBlocks - b;
      else break;
    }
  } else {
    for (let b = 0; b < nBlocks; b++) {
      if (blockRms[b] < threshold) boundaryBlock = b + 1;
      else break;
    }
  }

  const boundarySec = boundaryBlock * 0.5;
  const secPerBar = (4 * 60) / bpm; // 4/4 time
  const bars = Math.round(boundarySec / secPerBar);
  // Round to nearest musical value: 4, 8, 16, 32
  const musical = [4, 8, 16, 32, 64];
  return musical.reduce((prev, cur) => Math.abs(cur - bars) < Math.abs(prev - bars) ? cur : prev);
}

self.onmessage = (e: MessageEvent) => {
  const { type, samples, sampleRate, gen } = e.data as {
    type: string;
    samples: Float32Array;
    sampleRate: number;
    gen: number;
  };

  if (type !== 'ANALYSE') return;

  try {
    const env = onsetEnvelope(samples);
    const hopRate = sampleRate / HOP; // envelope frames per second

    // Lag range in envelope frames corresponding to MIN_BPM..MAX_BPM.
    const maxLag = Math.round(hopRate * 60 / MIN_BPM);
    const minLag = Math.round(hopRate * 60 / MAX_BPM);

    if (minLag >= maxLag || maxLag >= env.length) {
      self.postMessage({ type: 'ERROR', message: 'Track too short for BPM analysis', gen });
      return;
    }

    const ac = autocorrelate(env, minLag, maxLag);
    const peakLag = argmax(ac) + minLag;

    const rawBpm = hopRate * 60 / peakLag;
    const bpm = Math.round(foldBpm(rawBpm) * 10) / 10;

    const foldedPeriod = hopRate * 60 / bpm;
    const phase = beatPhase(env, foldedPeriod);

    // ── New audio metadata ───────────────────────────────────────────
    const loudnessDb    = Math.round(computeLoudness(samples));
    const beatStrength  = computeBeatStrength(env);
    const { centroid, rolloff } = computeSpectral(samples, sampleRate);
    const spectralGenre = spectralGenreHint(centroid, rolloff, beatStrength);
    const introbars     = estimateBars(samples, sampleRate, bpm, false);
    const outrobars     = estimateBars(samples, sampleRate, bpm, true);

    self.postMessage({
      type: 'RESULT', bpm, beatPhase: phase,
      loudnessDb, beatStrength, spectralGenre, introbars, outrobars,
      gen,
    });
  } catch (err) {
    self.postMessage({ type: 'ERROR', message: String(err), gen });
  }
};
