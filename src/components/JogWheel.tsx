/**
 * JogWheel — canvas-rendered professional DJ platter.
 *
 * Visual layers (outermost → innermost):
 *   1. Outer housing ring  — dark brushed aluminium with LED arc
 *   2. LED progress arc    — conic strip showing track position
 *   3. Metallic platter    — radial-gradient aluminium with concentric grooves
 *   4. Center hub label    — logo disc (or album art) with chrome rim
 *   5. Playhead dot        — glowing marker on the platter rim
 *
 * Mechanics:
 *   - Continuous rotation while playing (speed ∝ tempo).
 *   - Scratch / drag: rotational delta mapped to seek position.
 *   - Inertia: releasing a scratch gives the platter a brief spin-down.
 */

import { useCallback, useEffect, useRef } from 'react';

interface Props {
  position: number;     // 0..1 normalised playhead
  playing:  boolean;
  tempo:    number;     // playback rate (1.0 = normal)
  onSeek:   (norm: number) => void;
  color:    string;     // accent colour for this deck
  disabled: boolean;
  albumArt?: string;    // data-URL optional album cover
}

const ROTATIONS_PER_TRACK = 60;   // full spins over the whole track
const DEG_PER_SECOND      = 90;   // playback spin speed (degrees/sec) at tempo 1

// ── helpers ──────────────────────────────────────────────────────────────────

function hexToRgb(hex: string) {
  const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return r ? { r: parseInt(r[1], 16), g: parseInt(r[2], 16), b: parseInt(r[3], 16) }
           : { r: 0, g: 180, b: 255 };
}

function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

// Draw a full circle path (reused for clipping / fills)
function circlePath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
}

export default function JogWheel({
  position, playing, tempo, onSeek, color, disabled, albumArt,
}: Props) {
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const wrapRef     = useRef<HTMLDivElement>(null);

  // Mutable playback state — updated every render without causing re-renders
  const playingRef  = useRef(playing);
  const tempoRef    = useRef(tempo);
  const positionRef = useRef(position);
  const colorRef    = useRef(color);
  const disabledRef = useRef(disabled);
  const albumRef    = useRef<HTMLImageElement | null>(null);

  playingRef.current  = playing;
  tempoRef.current    = tempo;
  positionRef.current = position;
  colorRef.current    = color;
  disabledRef.current = disabled;

  // Rotation angle (degrees) — driven by RAF; not React state
  const angleRef      = useRef(position * 360 * ROTATIONS_PER_TRACK);
  const rafRef        = useRef<number>(0);
  const lastTimeRef   = useRef<number | null>(null);

  // Inertia: when the user releases a scratch, bleed velocity to zero
  const inertiaVelRef = useRef(0);   // deg/sec bleed velocity
  const isDraggingRef = useRef(false);

  // ── Album art image cache ──────────────────────────────────────────────────
  useEffect(() => {
    if (!albumArt) { albumRef.current = null; return; }
    const img = new Image();
    img.onload = () => { albumRef.current = img; };
    img.src = albumArt;
  }, [albumArt]);

  // ── Snap angle to position on external seek ───────────────────────────────
  useEffect(() => {
    if (!isDraggingRef.current) {
      angleRef.current = position * 360 * ROTATIONS_PER_TRACK;
    }
  }, [position]);

  // ── Main draw function ────────────────────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr  = window.devicePixelRatio || 1;
    const size = canvas.clientWidth;
    if (size === 0) return;

    const bsize = Math.round(size * dpr);
    if (canvas.width !== bsize || canvas.height !== bsize) {
      canvas.width  = bsize;
      canvas.height = bsize;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const R  = size / 2;              // outer radius
    const alpha = disabledRef.current ? 0.28 : 1;
    ctx.globalAlpha = alpha;

    const col   = hexToRgb(colorRef.current);
    const angle = angleRef.current;   // degrees, continuously incrementing

    // ── 1. Outer housing (premium dark chrome ring) ──────────────────────────
    {
      // Main housing body
      const grad = ctx.createRadialGradient(cx, cy * 0.5, R * 0.3, cx, cy, R);
      grad.addColorStop(0.0,  '#3d4260');
      grad.addColorStop(0.45, '#1e2238');
      grad.addColorStop(0.72, '#0e1020');
      grad.addColorStop(0.88, '#070810');
      grad.addColorStop(1.0,  '#030408');
      circlePath(ctx, cx, cy, R);
      ctx.fillStyle = grad;
      ctx.fill();

      // Brushed metal ring texture — radial highlight lines on housing
      for (let i = 0; i < 72; i++) {
        const rad = (i / 72) * Math.PI * 2;
        const inner = R * 0.88;
        const outer = R * 0.99;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
        ctx.strokeStyle = i % 4 === 0
          ? 'rgba(255,255,255,0.055)'
          : 'rgba(255,255,255,0.018)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      // Specular highlight (top-left)
      const hArc = ctx.createLinearGradient(cx - R, cy - R, cx + R * 0.4, cy + R * 0.4);
      hArc.addColorStop(0,   'rgba(255,255,255,0.13)');
      hArc.addColorStop(0.45,'rgba(255,255,255,0.04)');
      hArc.addColorStop(1,   'rgba(255,255,255,0)');
      circlePath(ctx, cx, cy, R);
      ctx.fillStyle = hArc;
      ctx.fill();

      // Chrome outer rim bevel
      ctx.beginPath();
      ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.89, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // ── 2. LED progress arc ──────────────────────────────────────────────────
    {
      const arcR     = R - 3.5;
      const arcW     = 5;
      const pos      = positionRef.current;
      const startRad = -Math.PI / 2;              // 12-o'clock
      const endRad   = startRad + pos * Math.PI * 2;

      // Dim track (unplayed)
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col.r},${col.g},${col.b},0.10)`;
      ctx.lineWidth   = arcW;
      ctx.stroke();

      // Lit track (played)
      if (pos > 0.003) {
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, startRad, endRad);
        ctx.strokeStyle = colorRef.current;
        ctx.lineWidth   = arcW;
        ctx.lineCap     = 'round';
        ctx.shadowColor = colorRef.current;
        ctx.shadowBlur  = playingRef.current ? 10 : 4;
        ctx.stroke();
        ctx.shadowBlur  = 0;
        ctx.lineCap     = 'butt';
      }

      // LED dot marks every 5% around the ring
      for (let i = 0; i < 20; i++) {
        const pct  = i / 20;
        const rad  = startRad + pct * Math.PI * 2;
        const dotX = cx + Math.cos(rad) * arcR;
        const dotY = cy + Math.sin(rad) * arcR;
        circlePath(ctx, dotX, dotY, 1.2);
        ctx.fillStyle = pct < pos
          ? `rgba(${col.r},${col.g},${col.b},0.85)`
          : `rgba(255,255,255,0.08)`;
        ctx.fill();
      }
    }

    // ── 3. Platter boundary shadow ────────────────────────────────────────────
    const platR = R * 0.855;
    {
      // Outer bevel ring (dark)
      circlePath(ctx, cx, cy, platR + 2);
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fill();
    }

    // ── 4. Metallic spinning platter ─────────────────────────────────────────
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.translate(-cx, -cy);

    // Clip to platter circle
    circlePath(ctx, cx, cy, platR);
    ctx.clip();

    // Base aluminium gradient (rotates with platter — gives metallic sheen)
    {
      const g = ctx.createRadialGradient(
        cx - platR * 0.20, cy - platR * 0.28, platR * 0.05,
        cx,                cy,                platR,
      );
      g.addColorStop(0.00, '#545870');
      g.addColorStop(0.18, '#2e3248');
      g.addColorStop(0.42, '#1a1d2e');
      g.addColorStop(0.70, '#0f1020');
      g.addColorStop(0.90, '#080910');
      g.addColorStop(1.00, '#050608');
      circlePath(ctx, cx, cy, platR);
      ctx.fillStyle = g;
      ctx.fill();
    }

    // Radial brushed-metal lines — more lines, richer texture
    {
      const steps = 180;
      for (let i = 0; i < steps; i++) {
        const rad  = (i / steps) * Math.PI * 2;
        const isMaj = i % 6 === 0;
        const isMed = i % 3 === 0;
        const opac = isMaj ? 0.055 : isMed ? 0.032 : 0.014;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * platR * 0.1, cy + Math.sin(rad) * platR * 0.1);
        ctx.lineTo(cx + Math.cos(rad) * platR,       cy + Math.sin(rad) * platR);
        ctx.strokeStyle = `rgba(255,255,255,${opac})`;
        ctx.lineWidth   = isMaj ? 0.9 : 0.65;
        ctx.stroke();
      }
    }

    // Concentric grooves — progressively finer toward the rim
    const grooveRadii = [
      platR * 0.92, platR * 0.84, platR * 0.76,
      platR * 0.68, platR * 0.60, platR * 0.52,
      platR * 0.44,
    ];
    grooveRadii.forEach((gr, idx) => {
      // Dark trough
      ctx.beginPath();
      ctx.arc(cx, cy, gr, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(0,0,0,${0.55 - idx * 0.04})`;
      ctx.lineWidth   = 1.5;
      ctx.stroke();
      // Specular highlight (slight offset above trough)
      ctx.beginPath();
      ctx.arc(cx, cy, gr + 0.9, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.055 - idx * 0.004})`;
      ctx.lineWidth   = 0.7;
      ctx.stroke();
    });

    // Spinning reference tick (accent-coloured radial line, near rim)
    {
      const inner = platR * 0.78;
      const outer = platR * 0.95;
      ctx.beginPath();
      ctx.moveTo(cx, cy - inner);
      ctx.lineTo(cx, cy - outer);
      ctx.strokeStyle = colorRef.current;
      ctx.lineWidth   = 2.5;
      ctx.lineCap     = 'round';
      ctx.shadowColor = colorRef.current;
      ctx.shadowBlur  = 8;
      ctx.stroke();
      ctx.shadowBlur  = 0;
      ctx.lineCap     = 'butt';
    }

    // Overlay reflection arc (top-left glint) — subtle, rotates with platter
    {
      const refGrad = ctx.createLinearGradient(cx - platR, cy - platR, cx + platR * 0.2, cy + platR * 0.2);
      refGrad.addColorStop(0,   'rgba(255,255,255,0.07)');
      refGrad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
      refGrad.addColorStop(1,   'rgba(255,255,255,0)');
      circlePath(ctx, cx, cy, platR);
      ctx.fillStyle = refGrad;
      ctx.fill();
    }

    ctx.restore();  // end rotating platter

    // ── 5. Static inner shadow ring (separates platter from center hub) ──────
    {
      const grad = ctx.createRadialGradient(cx, cy, platR * 0.30, cx, cy, platR * 0.40);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.50)');
      circlePath(ctx, cx, cy, platR);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // ── 6. Center hub / label disc ────────────────────────────────────────────
    {
      const hubR = platR * 0.305;

      // Chrome ring border of hub
      const chromGrad = ctx.createRadialGradient(
        cx - hubR * 0.35, cy - hubR * 0.45, hubR * 0.08,
        cx,               cy,               hubR,
      );
      chromGrad.addColorStop(0.00, '#72789a');
      chromGrad.addColorStop(0.35, '#333850');
      chromGrad.addColorStop(0.70, '#1c1f30');
      chromGrad.addColorStop(1.00, '#0a0b14');
      circlePath(ctx, cx, cy, hubR);
      ctx.fillStyle = chromGrad;
      ctx.fill();

      // Accent color outer ring glow
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col.r},${col.g},${col.b},0.7)`;
      ctx.lineWidth   = 2;
      ctx.shadowColor = colorRef.current;
      ctx.shadowBlur  = playingRef.current ? 12 : 5;
      ctx.stroke();
      ctx.shadowBlur  = 0;

      // Inner bright edge
      ctx.beginPath();
      ctx.arc(cx, cy, hubR - 2, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${col.r},${col.g},${col.b},0.20)`;
      ctx.lineWidth   = 1;
      ctx.stroke();

      // Album art or logo inside hub
      const artR = hubR * 0.84;
      if (albumRef.current) {
        ctx.save();
        circlePath(ctx, cx, cy, artR);
        ctx.clip();
        ctx.drawImage(albumRef.current, cx - artR, cy - artR, artR * 2, artR * 2);
        // Vignette over art
        const vig = ctx.createRadialGradient(cx, cy, artR * 0.6, cx, cy, artR);
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(0,0,0,0.45)');
        ctx.fillStyle = vig;
        ctx.fill();
        ctx.restore();
      } else {
        // Logo background with subtle grain
        const logoGrad = ctx.createRadialGradient(cx, cy - artR * 0.25, 0, cx, cy, artR);
        logoGrad.addColorStop(0, '#242840');
        logoGrad.addColorStop(0.6, '#141628');
        logoGrad.addColorStop(1, '#0a0c18');
        circlePath(ctx, cx, cy, artR);
        ctx.fillStyle = logoGrad;
        ctx.fill();

        // Deck letter (A or B based on color)
        if (!disabledRef.current) {
          const letter = col.r > 200 ? 'B' : 'A'; // blue = A, red = B
          ctx.font      = `900 ${Math.round(artR * 0.75)}px 'Segoe UI', system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = `rgba(${col.r},${col.g},${col.b},0.75)`;
          ctx.shadowColor = colorRef.current;
          ctx.shadowBlur  = 14;
          ctx.fillText(letter, cx, cy + 1);
          ctx.shadowBlur  = 0;
        }
      }

      // Inner specular glint on hub
      const glint = ctx.createLinearGradient(cx - hubR, cy - hubR, cx + hubR * 0.5, cy + hubR * 0.5);
      glint.addColorStop(0,   'rgba(255,255,255,0.16)');
      glint.addColorStop(0.35,'rgba(255,255,255,0.05)');
      glint.addColorStop(1,   'rgba(255,255,255,0)');
      circlePath(ctx, cx, cy, artR);
      ctx.fillStyle = glint;
      ctx.fill();

      // Center spindle dot with glow
      circlePath(ctx, cx, cy, 4);
      ctx.fillStyle = `rgba(${col.r},${col.g},${col.b},0.9)`;
      ctx.shadowColor = colorRef.current;
      ctx.shadowBlur  = 8;
      ctx.fill();
      ctx.shadowBlur  = 0;
      circlePath(ctx, cx, cy, 1.5);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.fill();
    }

    // ── 7. Playhead marker dot ────────────────────────────────────────────────
    {
      const markerAngle  = (angle * Math.PI) / 180;
      const markerRadius = platR * 0.895;
      const mx = cx + Math.cos(markerAngle - Math.PI / 2) * markerRadius;
      const my = cy + Math.sin(markerAngle - Math.PI / 2) * markerRadius;

      // Outer glow
      circlePath(ctx, mx, my, 7);
      ctx.fillStyle   = `rgba(${col.r},${col.g},${col.b},0.22)`;
      ctx.fill();

      // Bright core
      circlePath(ctx, mx, my, 4);
      ctx.fillStyle   = colorRef.current;
      ctx.shadowColor = colorRef.current;
      ctx.shadowBlur  = 14;
      ctx.fill();
      ctx.shadowBlur  = 0;

      // White highlight
      circlePath(ctx, mx - 1, my - 1, 1.3);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
    }

    // Reset globalAlpha
    ctx.globalAlpha = 1;
  }, []);

  // ── Animation loop ────────────────────────────────────────────────────────
  useEffect(() => {
    const animate = (now: number) => {
      if (lastTimeRef.current !== null) {
        const dt = (now - lastTimeRef.current) / 1000;

        if (isDraggingRef.current) {
          // While dragging: angle is driven by pointer delta (set in onPointerDown)
          // inertia is captured at pointer-up
        } else if (playingRef.current) {
          angleRef.current += DEG_PER_SECOND * tempoRef.current * dt;
          inertiaVelRef.current = DEG_PER_SECOND * tempoRef.current; // keep in sync
        } else if (Math.abs(inertiaVelRef.current) > 0.5) {
          // Spin-down after scratch release
          angleRef.current += inertiaVelRef.current * dt;
          inertiaVelRef.current = lerp(inertiaVelRef.current, 0, Math.min(1, dt * 4));
        }
      }
      lastTimeRef.current = now;
      draw();
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [draw]);

  // ── Resize observer ───────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);

  // ── Drag-to-scratch ───────────────────────────────────────────────────────
  const getAngle = useCallback((e: PointerEvent | React.PointerEvent, rect: DOMRect) => {
    const cx = rect.left + rect.width  / 2;
    const cy = rect.top  + rect.height / 2;
    return Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();

    isDraggingRef.current  = true;
    inertiaVelRef.current  = 0;

    let prevAngle    = getAngle(e, rect);
    let prevTime     = performance.now();
    let angularVel   = 0;            // deg/sec for inertia hand-off
    const startPos   = positionRef.current;
    let totalDelta   = 0;

    const onMove = (ev: PointerEvent) => {
      const now      = performance.now();
      const dt       = (now - prevTime) / 1000;
      const cur      = getAngle(ev, rect);
      let   delta    = cur - prevAngle;
      if (delta >  180) delta -= 360;
      if (delta < -180) delta += 360;

      // Track angular velocity for inertia
      angularVel = dt > 0 ? lerp(angularVel, delta / dt, 0.35) : angularVel;

      totalDelta         += delta;
      angleRef.current   += delta;
      prevAngle           = cur;
      prevTime            = now;

      // Map angular delta to normalised seek position
      const norm = Math.max(0, Math.min(1,
        startPos + totalDelta / (360 * ROTATIONS_PER_TRACK),
      ));
      onSeek(norm);
    };

    const onUp = () => {
      isDraggingRef.current = false;
      // Hand off angular velocity to inertia (capped to prevent wild spins)
      inertiaVelRef.current = Math.max(-800, Math.min(800, angularVel));
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup',   onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup',   onUp);
  }, [disabled, getAngle, onSeek]);

  return (
    <div ref={wrapRef} className={`jog-wheel${disabled ? ' jog-disabled' : ''}${playing ? ' jog-playing' : ''}`}>
      <canvas
        ref={canvasRef}
        className="jog-canvas"
        onPointerDown={onPointerDown}
        style={{ width: '100%', height: '100%', display: 'block', cursor: disabled ? 'default' : 'grab' }}
      />
    </div>
  );
}
