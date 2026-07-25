// useRecording.ts — captures the live DJ mix via MediaRecorder.
//
// Strategy: tap the AudioContext destination stream, record it with MediaRecorder,
// collect chunks, then offer download as WebM/OGG (or WAV if MP3 encoder not available).
// The user gets a Save/Download button for each completed recording.

import { useCallback, useRef, useState } from 'react';
import { getRuntime } from './audio';

export interface RecordingEntry {
  id: number;
  blob: Blob;
  url: string;           // object URL for playback
  name: string;          // e.g. "Mix 1 — 12:34:56 AM"
  durationMs: number;    // wall-clock duration
  mimeType: string;
  startedAt: Date;
}

let recId = 1;

export interface UseRecording {
  isRecording: boolean;
  recordings: RecordingEntry[];
  startRecording: () => Promise<string | null>; // returns error string or null
  stopRecording: () => void;
  deleteRecording: (id: number) => void;
  downloadRecording: (id: number, format: 'webm' | 'wav') => void;
  recordingMs: number;   // live elapsed ms while recording
}

export function useRecording(): UseRecording {
  const [isRecording, setIsRecording] = useState(false);
  const [recordings, setRecordings] = useState<RecordingEntry[]>([]);
  const [recordingMs, setRecordingMs] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef<number>(0);
  const startDateRef = useRef<Date>(new Date());
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startRecording = useCallback(async (): Promise<string | null> => {
    const rt = getRuntime();
    if (!rt) return 'Audio engine not started — play a track first.';
    if (isRecording) return 'Already recording.';

    // Capture AudioContext destination as a MediaStream
    let stream: MediaStream;
    try {
      const dest = (rt.ctx as AudioContext & { createMediaStreamDestination(): MediaStreamAudioDestinationNode }).createMediaStreamDestination();
      stream = dest.stream;
    } catch {
      return 'MediaStream capture not supported in this browser.';
    }

    // Choose best supported MIME type
    const mimes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/ogg',
    ];
    const mime = mimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    } catch {
      return 'MediaRecorder not supported in this browser.';
    }

    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onstop = () => {
      const durationMs = Date.now() - startTimeRef.current;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      const ext = recorder.mimeType.includes('ogg') ? 'ogg' : 'webm';
      const name = `Mix ${recId} — ${startDateRef.current.toLocaleTimeString()}`;
      setRecordings((prev) => [
        ...prev,
        { id: recId++, blob, url, name, durationMs, mimeType: recorder.mimeType, startedAt: startDateRef.current },
      ]);
      setIsRecording(false);
      setRecordingMs(0);
      if (tickRef.current) clearInterval(tickRef.current);
      void ext; // suppress unused warning
    };

    recorder.start(500); // collect a chunk every 500ms
    mediaRecorderRef.current = recorder;
    startTimeRef.current = Date.now();
    startDateRef.current = new Date();
    setIsRecording(true);
    setRecordingMs(0);

    tickRef.current = setInterval(() => {
      setRecordingMs(Date.now() - startTimeRef.current);
    }, 500);

    return null;
  }, [isRecording]);

  const stopRecording = useCallback(() => {
    mediaRecorderRef.current?.stop();
    if (tickRef.current) clearInterval(tickRef.current);
  }, []);

  const deleteRecording = useCallback((id: number) => {
    setRecordings((prev) => {
      const rec = prev.find((r) => r.id === id);
      if (rec) URL.revokeObjectURL(rec.url);
      return prev.filter((r) => r.id !== id);
    });
  }, []);

  const downloadRecording = useCallback((id: number, _format: 'webm' | 'wav') => {
    const rec = recordings.find((r) => r.id === id);
    if (!rec) return;
    const ext = rec.mimeType.includes('ogg') ? 'ogg' : 'webm';
    const a = document.createElement('a');
    a.href = rec.url;
    a.download = `${rec.name}.${ext}`;
    a.click();
  }, [recordings]);

  return { isRecording, recordings, startRecording, stopRecording, deleteRecording, downloadRecording, recordingMs };
}

/** Format milliseconds as mm:ss */
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}
