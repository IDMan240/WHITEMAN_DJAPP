// bpm.ts — main-thread interface to the BPM Web Worker.
//
// Wraps the worker postMessage protocol behind a simple async function.
// The `gen` (generation) counter is the race-guard: if a newer analysis
// starts before an older one finishes, the stale result is discarded.

export interface BpmResult {
  bpm: number;
  beatPhase: number;    // 0..1 normalised phase offset of the first beat
  loudnessDb: number;   // dBFS, rounded integer (e.g. -8)
  beatStrength: number; // 0–1 normalised onset energy variance
  spectralGenre: string; // broad genre hint from spectral features
  introbars: number;    // estimated intro length in bars
  outrobars: number;    // estimated outro length in bars
}

// Vite's ?worker import gives us a constructor for the worker module.
import BpmWorkerClass from './bpmWorker?worker';

let worker: Worker | null = null;

function getWorker(): Worker {
  if (!worker) worker = new BpmWorkerClass();
  return worker;
}

/**
 * Analyse `samples` off the main thread and return BPM + beat phase.
 * `gen` is an externally managed generation counter; pass the current value
 * when dispatching and compare on receipt — discard the result if gen has
 * advanced since the call was made.
 */
export function analyseBpm(
  samples: Float32Array,
  sampleRate: number,
  gen: number,
  onResult: (result: BpmResult, gen: number) => void,
  onError?: (message: string, gen: number) => void,
): void {
  const w = getWorker();

  const handler = (e: MessageEvent) => {
    const data = e.data as {
      type: string; gen: number; message: string;
      bpm: number; beatPhase: number;
      loudnessDb: number; beatStrength: number; spectralGenre: string;
      introbars: number; outrobars: number;
    };
    if (data.gen !== gen) return; // stale — a newer load has already fired
    w.removeEventListener('message', handler);
    if (data.type === 'RESULT') {
      onResult({
        bpm: data.bpm,
        beatPhase: data.beatPhase,
        loudnessDb: data.loudnessDb,
        beatStrength: data.beatStrength,
        spectralGenre: data.spectralGenre,
        introbars: data.introbars,
        outrobars: data.outrobars,
      }, data.gen);
    } else if (data.type === 'ERROR') {
      onError?.(data.message, data.gen);
    }
  };

  w.addEventListener('message', handler);
  // Transfer the buffer so the worker owns it — no copy, no shared-memory risk.
  w.postMessage({ type: 'ANALYSE', samples, sampleRate, gen }, [samples.buffer]);
}
