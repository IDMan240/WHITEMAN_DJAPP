/**
 * PerformancePads.tsx — 8×8 RGB Performance Pad System
 *
 * Features:
 *  - 8 bank tabs with colour-coded accent
 *  - 8 pads per bank with glow / press / hover / ripple animations
 *  - Drag-and-drop sample assignment
 *  - Right-click context menu: rename, change mode, volume, color, clear
 *  - Save / load / delete pad layouts
 *  - AI bank suggestion badge
 */

import { useCallback, useRef, useState } from 'react';
import type { PadSlot } from '../padEngine';
import { getPadAudioContext } from '../padEngine';
import type { UsePads } from '../usePads';
import { PAD_BANKS } from '../usePads';

// ─── Ripple helper ────────────────────────────────────────────────────────────

interface Ripple { id: number; x: number; y: number }

let _rippleId = 0;

function useRipples() {
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const spawn = useCallback((e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const id = ++_rippleId;
    setRipples((r) => [...r, { id, x, y }]);
    setTimeout(() => setRipples((r) => r.filter((rp) => rp.id !== id)), 600);
  }, []);
  return { ripples, spawn };
}

// ─── Context menu ─────────────────────────────────────────────────────────────

interface CtxMenu {
  bankId: string;
  padIdx: number;
  x: number;
  y: number;
}

// ─── Single Pad ───────────────────────────────────────────────────────────────

interface PadProps {
  slot: PadSlot;
  bankColor: string;
  isLooping: boolean;
  onFire: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  padIndex: number;
}

function Pad({ slot, bankColor: _bankColor, isLooping, onFire, onContextMenu, onDragOver, onDrop, padIndex }: PadProps) {
  const { ripples, spawn } = useRipples();
  const [pressed, setPressed] = useState(false);

  const handleClick = (e: React.MouseEvent) => {
    spawn(e);
    setPressed(true);
    setTimeout(() => setPressed(false), 120);
    onFire(e);
  };

  const glowColor = slot.color;
  const isLit = isLooping || slot.loading;

  return (
    <button
      className={`perf-pad${isLit ? ' perf-pad-lit' : ''}${pressed ? ' perf-pad-pressed' : ''}${slot.loading ? ' perf-pad-loading' : ''}`}
      style={{ '--pad-color': glowColor } as React.CSSProperties}
      onClick={handleClick}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDrop={onDrop}
      aria-label={`${slot.label}${slot.sample ? ` (${slot.sample.name})` : ''}`}
    >
      {ripples.map((rp) => (
        <span
          key={rp.id}
          className="perf-ripple"
          style={{ left: rp.x, top: rp.y }}
        />
      ))}
      <span className="perf-pad-num">{padIndex + 1}</span>
      <span className="perf-pad-label">{slot.label}</span>
      {slot.loading && <span className="perf-pad-dot perf-pad-dot-loading" />}
      {slot.sample && !slot.loading && <span className="perf-pad-dot perf-pad-dot-loaded" />}
      {isLooping && <span className="perf-pad-loop-badge">LOOP</span>}
      {slot.mode === 'loop' && !isLooping && <span className="perf-pad-mode-badge">↻</span>}
    </button>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

interface Props {
  pads: UsePads;
  /** Called when user requests audio context init (first gesture) */
  ensureAudio: () => Promise<void>;
  /** Genre of currently playing track, for AI suggestions */
  trackGenre?: string;
}

export default function PerformancePads({ pads, ensureAudio, trackGenre }: Props) {
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null);
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [saveLayoutName, setSaveLayoutName] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ bankId: string; padIdx: number } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [showLayouts, setShowLayouts] = useState(false);
  const [looping, setLooping] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropTargetRef = useRef<{ bankId: string; padIdx: number } | null>(null);

  const activeBank = PAD_BANKS.find((b) => b.id === pads.activeBank) ?? PAD_BANKS[0];
  const bankSlots = pads.slots[pads.activeBank] ?? [];

  // ── Drag-and-drop ─────────────────────────────────────────────────────────

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent, bankId: string, padIdx: number) => {
      e.preventDefault();
      await ensureAudio();
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        /\.(wav|mp3|ogg)$/i.test(f.name)
      );
      if (files[0]) await pads.assignSample(bankId, padIdx, files[0]);
    },
    [ensureAudio, pads]
  );

  // ── Fire pad ──────────────────────────────────────────────────────────────

  const handleFire = useCallback(
    async (bankId: string, padIdx: number) => {
      await ensureAudio();
      getPadAudioContext(); // ensure resumed
      const slot = pads.slots[bankId]?.[padIdx];
      if (!slot) return;
      if (slot.mode === 'loop') {
        const key = `${bankId}-${padIdx}`;
        setLooping((prev) => {
          const next = new Set(prev);
          if (next.has(key)) { next.delete(key); pads.stop(bankId, padIdx); }
          else { next.add(key); pads.fire(bankId, padIdx); }
          return next;
        });
      } else {
        pads.fire(bankId, padIdx);
      }
    },
    [ensureAudio, pads]
  );

  // ── Context menu ──────────────────────────────────────────────────────────

  const openCtxMenu = useCallback((e: React.MouseEvent, bankId: string, padIdx: number) => {
    e.preventDefault();
    setCtxMenu({ bankId, padIdx, x: e.clientX, y: e.clientY });
  }, []);

  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);

  // ── File import ───────────────────────────────────────────────────────────

  const startImport = useCallback((bankId: string, padIdx: number) => {
    dropTargetRef.current = { bankId, padIdx };
    fileInputRef.current?.click();
    closeCtxMenu();
  }, [closeCtxMenu]);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const target = dropTargetRef.current;
      const file = e.target.files?.[0];
      if (!target || !file) return;
      await ensureAudio();
      await pads.assignSample(target.bankId, target.padIdx, file);
      e.target.value = '';
    },
    [ensureAudio, pads]
  );

  // ── Rename ────────────────────────────────────────────────────────────────

  const startRename = (bankId: string, padIdx: number) => {
    setRenameTarget({ bankId, padIdx });
    setRenameValue(pads.slots[bankId][padIdx].label);
    closeCtxMenu();
  };

  const commitRename = () => {
    if (renameTarget && renameValue.trim()) {
      pads.renamepad(renameTarget.bankId, renameTarget.padIdx, renameValue.trim());
    }
    setRenameTarget(null);
  };

  // ── Save / Load layout ────────────────────────────────────────────────────

  const handleSaveLayout = () => {
    const name = saveLayoutName.trim() || `Layout ${new Date().toLocaleTimeString()}`;
    pads.saveLayout(name);
    setSaveLayoutName('');
    setShowSaveInput(false);
  };

  const handleLoadLayout = async (name: string) => {
    await ensureAudio();
    await pads.loadLayout(name);
    setShowLayouts(false);
  };

  // ── AI suggestion ─────────────────────────────────────────────────────────

  const handleAISuggest = () => {
    pads.suggestBank(trackGenre);
  };

  // ── Context-menu actions ──────────────────────────────────────────────────

  const ctxSlot = ctxMenu ? pads.slots[ctxMenu.bankId]?.[ctxMenu.padIdx] : null;

  return (
    <section className="perf-pads-panel" onClick={() => setCtxMenu(null)}>
      {/* ── Bank selector tabs ── */}
      <div className="perf-bank-tabs">
        {PAD_BANKS.map((bank) => (
          <button
            key={bank.id}
            className={`perf-bank-tab${pads.activeBank === bank.id ? ' perf-bank-tab-active' : ''}`}
            style={{ '--bank-color': bank.color } as React.CSSProperties}
            onClick={() => pads.setActiveBank(bank.id)}
            title={bank.label}
          >
            <span
              className="perf-bank-dot"
              style={{ background: bank.color }}
            />
            <span className="perf-bank-tab-label">{bank.label}</span>
            {pads.aiSuggestedBank === bank.id && (
              <span className="perf-bank-ai-badge" title="AI Suggestion">AI</span>
            )}
          </button>
        ))}
      </div>

      {/* ── Pad grid ── */}
      <div
        className="perf-pad-grid"
        style={{ '--bank-color': activeBank.color } as React.CSSProperties}
      >
        {bankSlots.map((slot, i) => (
          <Pad
            key={slot.id}
            slot={slot}
            bankColor={activeBank.color}
            padIndex={i}
            isLooping={looping.has(`${pads.activeBank}-${i}`)}
            onFire={(e) => { e.stopPropagation(); handleFire(pads.activeBank, i); }}
            onContextMenu={(e) => { e.stopPropagation(); openCtxMenu(e, pads.activeBank, i); }}
            onDragOver={handleDragOver}
            onDrop={(e) => handleDrop(e, pads.activeBank, i)}
          />
        ))}
      </div>

      {/* ── Toolbar ── */}
      <div className="perf-toolbar">
        <button className="perf-tool-btn" onClick={handleAISuggest} title="AI suggests a bank based on loaded track">
          ✦ AI Pick
        </button>
        <button className="perf-tool-btn" onClick={() => { setShowSaveInput((v) => !v); setShowLayouts(false); }}>
          💾 Save
        </button>
        <button className="perf-tool-btn" onClick={() => { setShowLayouts((v) => !v); setShowSaveInput(false); }} disabled={pads.savedLayouts.length === 0}>
          📂 Load
        </button>
      </div>

      {/* ── Save input ── */}
      {showSaveInput && (
        <div className="perf-save-row" onClick={(e) => e.stopPropagation()}>
          <input
            className="perf-save-input"
            placeholder="Layout name…"
            value={saveLayoutName}
            onChange={(e) => setSaveLayoutName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSaveLayout(); if (e.key === 'Escape') setShowSaveInput(false); }}
            autoFocus
          />
          <button className="perf-tool-btn" onClick={handleSaveLayout}>Save</button>
          <button className="perf-tool-btn" onClick={() => setShowSaveInput(false)}>✕</button>
        </div>
      )}

      {/* ── Load list ── */}
      {showLayouts && pads.savedLayouts.length > 0 && (
        <div className="perf-layout-list" onClick={(e) => e.stopPropagation()}>
          {pads.savedLayouts.map((name) => (
            <div key={name} className="perf-layout-row">
              <span className="perf-layout-name">{name}</span>
              <button className="perf-tool-btn" onClick={() => handleLoadLayout(name)}>Load</button>
              <button className="perf-tool-btn perf-del-btn" onClick={() => pads.deleteLayout(name)}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* ── Context menu ── */}
      {ctxMenu && ctxSlot && (
        <div
          className="perf-ctx-menu"
          style={{ top: ctxMenu.y, left: ctxMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="perf-ctx-title">{ctxSlot.label}</div>

          <button className="perf-ctx-item" onClick={() => startImport(ctxMenu.bankId, ctxMenu.padIdx)}>
            📁 Import sample…
          </button>

          <button className="perf-ctx-item" onClick={() => startRename(ctxMenu.bankId, ctxMenu.padIdx)}>
            ✏️ Rename
          </button>

          <div className="perf-ctx-sep" />

          <div className="perf-ctx-label">Mode</div>
          {(['oneshot', 'loop'] as const).map((m) => (
            <button
              key={m}
              className={`perf-ctx-item${ctxSlot.mode === m ? ' perf-ctx-item-active' : ''}`}
              onClick={() => { pads.setMode(ctxMenu.bankId, ctxMenu.padIdx, m); closeCtxMenu(); }}
            >
              {m === 'oneshot' ? '▶ One-shot' : '↻ Loop'}
            </button>
          ))}

          <div className="perf-ctx-sep" />

          <div className="perf-ctx-label">Volume {Math.round(ctxSlot.volume * 100)}%</div>
          <input
            type="range" min="0" max="1" step="0.01"
            value={ctxSlot.volume}
            className="perf-ctx-volume"
            onChange={(e) => pads.setVolume(ctxMenu.bankId, ctxMenu.padIdx, parseFloat(e.target.value))}
          />

          <div className="perf-ctx-sep" />

          <div className="perf-ctx-label">Color</div>
          <div className="perf-ctx-colors">
            {['#00e676','#ff9100','#ffdd00','#ff4466','#c084fc','#40c4ff','#3b82d4','#ffffff','#ef4444','#34d399'].map((c) => (
              <button
                key={c}
                className={`perf-ctx-color-swatch${ctxSlot.color === c ? ' perf-ctx-color-active' : ''}`}
                style={{ background: c }}
                onClick={() => { pads.setColor(ctxMenu.bankId, ctxMenu.padIdx, c); closeCtxMenu(); }}
              />
            ))}
          </div>

          <div className="perf-ctx-sep" />

          {ctxSlot.sample && (
            <button className="perf-ctx-item perf-ctx-clear" onClick={() => { pads.clearPad(ctxMenu.bankId, ctxMenu.padIdx); closeCtxMenu(); }}>
              🗑 Clear pad
            </button>
          )}
        </div>
      )}

      {/* ── Rename inline ── */}
      {renameTarget && (
        <div className="perf-rename-overlay" onClick={commitRename}>
          <div className="perf-rename-box" onClick={(e) => e.stopPropagation()}>
            <label className="perf-rename-label">Rename pad</label>
            <input
              className="perf-save-input"
              value={renameValue}
              autoFocus
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenameTarget(null); }}
            />
            <button className="perf-tool-btn" onClick={commitRename}>OK</button>
          </div>
        </div>
      )}

      {/* ── Hidden file input ── */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".wav,.mp3,.ogg,audio/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
    </section>
  );
}
