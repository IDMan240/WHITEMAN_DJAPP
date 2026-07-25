// Waveform — canvas waveform with playhead, click-to-seek, and scroll-to-zoom.
//
// Performance matters here: the playhead moves ~20x/sec, so redrawing the full
// thousands-of-segments waveform every tick would jank the main thread (and, paired
// with the audio worklet's event stream, can spiral into a crash). Instead we render
// the peaks ONCE to an offscreen bitmap, normalized to fill the height, and each frame
// just blit the visible slice of that bitmap and stroke one playhead line.
//
// Zoom: the mouse wheel shrinks/grows the visible fraction of the track; when zoomed
// in, the view follows the playhead (centered, clamped at the ends) — like the
// desktop app's scrolling waveform.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackPeaks } from '../track';

interface Props {
  peaks: TrackPeaks | null;
  position: number; // normalized 0..1
  onSeek: (norm: number) => void;
  cueNorm?: number | null;
  loopIn?: number | null;
  loopOut?: number | null;
  bpm?: number | null;
  beatPhase?: number;
  duration?: number;
  color?: string; // waveform stroke colour
}

const CACHE_HEIGHT = 256;
const MIN_WINDOW = 0.02;

// Convert hex color to rgba for gradient use
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? { r: parseInt(result[1], 16), g: parseInt(result[2], 16), b: parseInt(result[3], 16) }
    : { r: 0, b: 180, g: 255 };
}

export default function Waveform({ peaks, position, onSeek, cueNorm, loopIn, loopOut, bpm, beatPhase = 0, duration, color = '#00b4ff' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cacheRef = useRef<HTMLCanvasElement | null>(null);
  const [windowFrac, setWindowFrac] = useState(1);

  useEffect(() => {
    setWindowFrac(1);
  }, [peaks]);

  // Render peaks to offscreen bitmap with gradient fill
  useEffect(() => {
    if (!peaks) {
      cacheRef.current = null;
      return;
    }
    const w = peaks.buckets;
    let off = cacheRef.current;
    if (!off) {
      off = document.createElement('canvas');
      cacheRef.current = off;
    }
    off.width = w;
    off.height = CACHE_HEIGHT;
    const c = off.getContext('2d');
    if (!c) return;

    let peak = 0;
    for (let i = 0; i < w; i++) {
      const m = Math.max(Math.abs(peaks.min[i]), Math.abs(peaks.max[i]));
      if (m > peak) peak = m;
    }
    const norm = peak > 0 ? 1 / peak : 1;
    const mid = CACHE_HEIGHT / 2;

    c.clearRect(0, 0, w, CACHE_HEIGHT);

    // Draw filled waveform with gradient
    const rgb = hexToRgb(color);
    const grad = c.createLinearGradient(0, 0, 0, CACHE_HEIGHT);
    grad.addColorStop(0,   `rgba(${rgb.r},${rgb.g},${rgb.b},0.9)`);
    grad.addColorStop(0.4, `rgba(${rgb.r},${rgb.g},${rgb.b},0.7)`);
    grad.addColorStop(0.5, `rgba(${rgb.r},${rgb.g},${rgb.b},0.4)`);
    grad.addColorStop(0.6, `rgba(${rgb.r},${rgb.g},${rgb.b},0.7)`);
    grad.addColorStop(1,   `rgba(${rgb.r},${rgb.g},${rgb.b},0.9)`);

    // Draw filled bars
    c.fillStyle = grad;
    for (let x = 0; x < w; x++) {
      const topY  = mid - peaks.max[x] * norm * mid;
      const botY  = mid - peaks.min[x] * norm * mid;
      const h = botY - topY;
      if (h > 0) c.fillRect(x, topY, 1, h);
    }

    // Draw mirror outline
    c.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},0.95)`;
    c.lineWidth = 0.5;
    c.beginPath();
    for (let x = 0; x < w; x++) {
      c.moveTo(x + 0.5, mid - peaks.max[x] * norm * mid);
      c.lineTo(x + 0.5, mid - peaks.min[x] * norm * mid);
    }
    c.stroke();
  }, [peaks, color]);

  const windowFor = useCallback(
    (totalBuckets: number) => {
      const win = Math.max(1, Math.round(totalBuckets * windowFrac));
      const center = position * totalBuckets;
      const start = Math.max(0, Math.min(totalBuckets - win, center - win / 2));
      return { start, win };
    },
    [position, windowFrac],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW === 0 || cssH === 0) return;

    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Background gradient — slightly richer
    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    bgGrad.addColorStop(0,   '#090c18');
    bgGrad.addColorStop(0.5, '#050710');
    bgGrad.addColorStop(1,   '#090c18');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 0.5;
    for (const y of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, cssH * y);
      ctx.lineTo(cssW, cssH * y);
      ctx.stroke();
    }

    const cache = cacheRef.current;
    if (!cache) {
      return;
    }

    const total = cache.width;
    const { start, win } = windowFor(total);

    // Blit the visible slice
    ctx.drawImage(cache, start, 0, win, cache.height, 0, 0, cssW, cssH);

    const toX = (norm: number) => ((norm * total - start) / win) * cssW;

    // Beat-grid overlay — measure lines in accent, beats dimmer
    if (bpm != null && duration && duration > 0) {
      const rgb = hexToRgb(color);
      const beatInterval = 60 / bpm;
      const firstBeat = beatPhase * beatInterval;
      let beatCount = 0;
      for (let t = firstBeat; t < duration; t += beatInterval) {
        const norm = t / duration;
        const x = toX(norm);
        if (x < 0 || x > cssW) { beatCount++; continue; }
        const isMeasure = beatCount % 4 === 0;
        const isHalfBar = beatCount % 2 === 0;
        ctx.beginPath();
        ctx.moveTo(x, isMeasure ? 0 : isHalfBar ? cssH * 0.15 : cssH * 0.28);
        ctx.lineTo(x, isMeasure ? cssH : isHalfBar ? cssH * 0.85 : cssH * 0.72);
        if (isMeasure) {
          ctx.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},0.32)`;
          ctx.lineWidth = 1.2;
        } else if (isHalfBar) {
          ctx.strokeStyle = `rgba(${rgb.r},${rgb.g},${rgb.b},0.14)`;
          ctx.lineWidth = 0.8;
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          ctx.lineWidth = 0.6;
        }
        ctx.stroke();
        beatCount++;
      }
    }

    // Loop region tint
    if (loopIn != null && loopOut != null) {
      const inX  = toX(loopIn);
      const outX = toX(loopOut);
      ctx.fillStyle = 'rgba(0,230,118,0.12)';
      ctx.fillRect(inX, 0, outX - inX, cssH);
      // Loop border lines
      ctx.strokeStyle = 'rgba(0,230,118,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(inX, 0); ctx.lineTo(inX, cssH);
      ctx.moveTo(outX, 0); ctx.lineTo(outX, cssH);
      ctx.stroke();
    }

    // Playhead progress overlay (already-played portion slightly dimmer)
    const playX = toX(position);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 0, playX, cssH);

    const drawMarker = (norm: number, markerColor: string, label: string) => {
      const x = toX(norm);
      if (x < -2 || x > cssW + 2) return;
      // Glow line
      ctx.save();
      ctx.shadowColor = markerColor;
      ctx.shadowBlur = 4;
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
      ctx.stroke();
      ctx.restore();
      // Label badge with rounded rect
      const pad = 3;
      ctx.font = 'bold 8px system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + pad * 2;
      const bh = 13;
      ctx.fillStyle = markerColor;
      ctx.beginPath();
      ctx.roundRect?.(x + 1, 1, bw, bh, 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillText(label, x + 1 + pad, 10);
    };

    if (loopIn  != null) drawMarker(loopIn,  '#00e676', 'IN');
    if (loopOut != null) drawMarker(loopOut, '#ff9800', 'OUT');
    if (cueNorm != null) drawMarker(cueNorm, '#ffcc33', 'CUE');

    // Playhead — bright white line with glow
    ctx.save();
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, cssH);
    ctx.stroke();
    ctx.restore();

    // Playhead triangle cap
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(playX - 5, 0);
    ctx.lineTo(playX + 5, 0);
    ctx.lineTo(playX, 7);
    ctx.closePath();
    ctx.fill();
  }, [position, windowFor, cueNorm, loopIn, loopOut, bpm, beatPhase, duration]);

  useEffect(() => { draw(); }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.2 : 1 / 1.2;
      setWindowFrac((f) => Math.max(MIN_WINDOW, Math.min(1, f * factor)));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cache = cacheRef.current;
    if (!cache) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    const total = cache.width;
    const { start, win } = windowFor(total);
    onSeek((start + frac * win) / total);
  };

  return <canvas ref={canvasRef} className="waveform" onClick={handleClick} />;
}
