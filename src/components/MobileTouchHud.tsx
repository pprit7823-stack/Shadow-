import { useRef, useState } from 'react';
import {
  Crosshair,
  Footprints,
  Hand,
  HeartPulse,
  Map as MapIcon,
  Package,
  RotateCw,
  Shield,
  ArrowUp,
  ChevronDown,
} from 'lucide-react';
import type { VirtualControlState } from './BattleRoyaleViewport.tsx';

export interface HudButtonOffset {
  x: number;
  y: number;
}

export type HudOffsetsMap = Record<string, HudButtonOffset>;

const HUD_LAYOUT_STORAGE_KEY = 'shadow_strike_hud_offsets_v1';

export function loadHudOffsets(): HudOffsetsMap {
  try {
    const raw = localStorage.getItem(HUD_LAYOUT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as HudOffsetsMap) : {};
  } catch {
    return {};
  }
}

export function saveHudOffsets(offsets: HudOffsetsMap) {
  try {
    localStorage.setItem(HUD_LAYOUT_STORAGE_KEY, JSON.stringify(offsets));
  } catch {
    // ignore
  }
}

interface MobileTouchHudProps {
  virtualControlsRef: React.MutableRefObject<VirtualControlState>;
  hudScale: number;
  editMode: boolean;
  onExitEditMode?: () => void;
  hasNearbyLoot: boolean;
  inAircraft: boolean;
  onToggleInventory: () => void;
  onToggleMap: () => void;
  onUseMedkit: () => void;
  onUseShield: () => void;
  medkits: number;
  shieldCells: number;
}

export function MobileTouchHud({
  virtualControlsRef,
  hudScale,
  editMode,
  onExitEditMode,
  hasNearbyLoot,
  inAircraft,
  onToggleInventory,
  onToggleMap,
  onUseMedkit,
  onUseShield,
  medkits,
  shieldCells,
}: MobileTouchHudProps) {
  const [offsets, setOffsets] = useState<HudOffsetsMap>(() => loadHudOffsets());
  const [stickKnob, setStickKnob] = useState({ x: 0, y: 0 });
  const [sprinting, setSprinting] = useState(false);
  const [crouching, setCrouching] = useState(false);

  const stickOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const lookPointerRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const dragStateRef = useRef<{ key: string; startX: number; startY: number; baseX: number; baseY: number } | null>(
    null,
  );

  const getOffset = (key: string): HudButtonOffset => offsets[key] || { x: 0, y: 0 };

  const startDragButton = (key: string, e: React.PointerEvent) => {
    if (!editMode) return;
    e.stopPropagation();
    const cur = getOffset(key);
    dragStateRef.current = {
      key,
      startX: e.clientX,
      startY: e.clientY,
      baseX: cur.x,
      baseY: cur.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDragButton = (e: React.PointerEvent) => {
    if (!editMode || !dragStateRef.current) return;
    const d = dragStateRef.current;
    const next = {
      ...offsets,
      [d.key]: {
        x: Math.round(d.baseX + (e.clientX - d.startX)),
        y: Math.round(d.baseY + (e.clientY - d.startY)),
      },
    };
    setOffsets(next);
  };

  const endDragButton = () => {
    if (!editMode || !dragStateRef.current) return;
    dragStateRef.current = null;
    saveHudOffsets(offsets);
  };

  const joyOffset = getOffset('joystick');
  const fireOffset = getOffset('fire');
  const jumpOffset = getOffset('jump');
  const crouchOffset = getOffset('crouch');
  const aimOffset = getOffset('aim');
  const reloadOffset = getOffset('reload');

  return (
    <div className="absolute inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Right Half Camera Look Surface (active when not editing) */}
      {!editMode && (
        <div
          className="absolute top-16 right-0 bottom-0 left-[42%] pointer-events-auto touch-none"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return;
            lookPointerRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const lp = lookPointerRef.current;
            if (!lp || lp.pointerId !== e.pointerId) return;
            virtualControlsRef.current.lookDeltaX += e.clientX - lp.x;
            virtualControlsRef.current.lookDeltaY += e.clientY - lp.y;
            lp.x = e.clientX;
            lp.y = e.clientY;
          }}
          onPointerUp={(e) => {
            if (lookPointerRef.current?.pointerId === e.pointerId) {
              lookPointerRef.current = null;
            }
          }}
          onPointerCancel={() => {
            lookPointerRef.current = null;
          }}
        />
      )}

      {editMode && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-auto flex items-center gap-3 px-4 py-2 rounded-lg bg-[#0F172A] border border-amber-400/60 text-xs font-semibold text-amber-300">
          <span>Drag buttons to customize Android HUD layout</span>
          <button
            type="button"
            onClick={() => {
              setOffsets({});
              saveHudOffsets({});
            }}
            className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onExitEditMode}
            className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-bold"
          >
            Done
          </button>
        </div>
      )}

      {/* Left Virtual Thumbstick */}
      <div
        className="absolute bottom-7 left-7 pointer-events-auto touch-none"
        style={{
          transform: `translate(${joyOffset.x}px, ${joyOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) {
            startDragButton('joystick', e);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          stickOriginRef.current = { x: cx, y: cy, pointerId: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (editMode) {
            moveDragButton(e);
            return;
          }
          const st = stickOriginRef.current;
          if (!st || st.pointerId !== e.pointerId) return;
          const maxR = 46;
          const dx = e.clientX - st.x;
          const dy = e.clientY - st.y;
          const dist = Math.hypot(dx, dy);
          const clamped = Math.min(maxR, dist);
          const angle = Math.atan2(dy, dx);
          const kx = Math.cos(angle) * clamped;
          const ky = Math.sin(angle) * clamped;
          setStickKnob({ x: kx, y: ky });
          virtualControlsRef.current.moveX = kx / maxR;
          virtualControlsRef.current.moveY = ky / maxR;
          if (dist > maxR * 0.92 && -ky / maxR > 0.6) {
            virtualControlsRef.current.sprinting = true;
            setSprinting(true);
          }
        }}
        onPointerUp={(e) => {
          if (editMode) {
            endDragButton();
            return;
          }
          if (stickOriginRef.current?.pointerId === e.pointerId) {
            stickOriginRef.current = null;
            setStickKnob({ x: 0, y: 0 });
            virtualControlsRef.current.moveX = 0;
            virtualControlsRef.current.moveY = 0;
          }
        }}
        onPointerCancel={() => {
          stickOriginRef.current = null;
          setStickKnob({ x: 0, y: 0 });
          virtualControlsRef.current.moveX = 0;
          virtualControlsRef.current.moveY = 0;
        }}
      >
        <div
          className={`w-32 h-32 rounded-full border-2 flex items-center justify-center ${
            editMode ? 'border-amber-400 bg-amber-500/15' : 'border-sky-400/40 bg-[#0B1220]/70'
          }`}
        >
          <div
            className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 to-sky-400 shadow-md"
            style={{ transform: `translate(${stickKnob.x}px, ${stickKnob.y}px)` }}
          />
        </div>
      </div>

      {/* Sprint Toggle + Quick Heal / Bag */}
      <div
        className="absolute bottom-44 left-8 flex items-center gap-2 pointer-events-auto"
        style={{ transform: `scale(${hudScale})` }}
      >
        <button
          type="button"
          onClick={() => {
            const next = !sprinting;
            setSprinting(next);
            virtualControlsRef.current.sprinting = next;
          }}
          className={`w-11 h-11 rounded-full border flex items-center justify-center ${
            sprinting
              ? 'bg-amber-500 text-slate-950 border-amber-300'
              : 'bg-[#0B1220]/80 text-slate-200 border-slate-600'
          }`}
          aria-label="Sprint"
        >
          <Footprints className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={onToggleInventory}
          className="w-11 h-11 rounded-full bg-[#0B1220]/80 border border-slate-600 text-slate-200 flex items-center justify-center"
          aria-label="Inventory"
        >
          <Package className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={onToggleMap}
          className="w-11 h-11 rounded-full bg-[#0B1220]/80 border border-slate-600 text-slate-200 flex items-center justify-center"
          aria-label="Map"
        >
          <MapIcon className="w-5 h-5" />
        </button>
        {medkits > 0 && (
          <button
            type="button"
            onClick={onUseMedkit}
            className="px-2.5 h-11 rounded-full bg-emerald-950/90 border border-emerald-500/60 text-emerald-300 flex items-center gap-1 text-xs font-bold"
          >
            <HeartPulse className="w-4 h-4" />
            <span>{medkits}</span>
          </button>
        )}
        {shieldCells > 0 && (
          <button
            type="button"
            onClick={onUseShield}
            className="px-2.5 h-11 rounded-full bg-sky-950/90 border border-sky-500/60 text-sky-300 flex items-center gap-1 text-xs font-bold"
          >
            <Shield className="w-4 h-4" />
            <span>{shieldCells}</span>
          </button>
        )}
      </div>

      {/* Interact / Eject Prompt Button */}
      {(hasNearbyLoot || inAircraft) && (
        <button
          type="button"
          onClick={() => {
            if (inAircraft) virtualControlsRef.current.jumpPressed = true;
            else virtualControlsRef.current.interactPressed = true;
          }}
          className="pointer-events-auto absolute bottom-32 left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs tracking-wider uppercase flex items-center gap-2 shadow-lg"
        >
          <Hand className="w-4 h-4" />
          <span>{inAircraft ? 'Drop From Aircraft' : 'Pick Up Loot'}</span>
        </button>
      )}

      {/* Right Action Cluster: Fire, Aim, Jump, Crouch, Reload */}
      <button
        type="button"
        style={{
          transform: `translate(${fireOffset.x}px, ${fireOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) return startDragButton('fire', e);
          virtualControlsRef.current.firing = true;
        }}
        onPointerMove={moveDragButton}
        onPointerUp={() => {
          if (editMode) return endDragButton();
          virtualControlsRef.current.firing = false;
        }}
        onPointerCancel={() => {
          virtualControlsRef.current.firing = false;
        }}
        className={`pointer-events-auto absolute bottom-10 right-8 w-20 h-20 rounded-full border-2 flex items-center justify-center shadow-lg touch-none ${
          editMode ? 'border-amber-400 bg-amber-500/25' : 'border-amber-400 bg-amber-500/85 text-slate-950'
        }`}
        aria-label="Fire"
      >
        <Crosshair className="w-8 h-8" />
      </button>

      <button
        type="button"
        style={{
          transform: `translate(${aimOffset.x}px, ${aimOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) return startDragButton('aim', e);
          virtualControlsRef.current.aiming = !virtualControlsRef.current.aiming;
        }}
        onPointerMove={moveDragButton}
        onPointerUp={endDragButton}
        className="pointer-events-auto absolute bottom-34 right-10 w-13 h-13 rounded-full bg-[#0B1220]/85 border border-sky-400/60 text-sky-300 flex items-center justify-center text-xs font-bold touch-none"
        aria-label="Aim"
      >
        ADS
      </button>

      <button
        type="button"
        style={{
          transform: `translate(${jumpOffset.x}px, ${jumpOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) return startDragButton('jump', e);
          virtualControlsRef.current.jumpPressed = true;
        }}
        onPointerMove={moveDragButton}
        onPointerUp={endDragButton}
        className="pointer-events-auto absolute bottom-28 right-28 w-13 h-13 rounded-full bg-[#0B1220]/85 border border-slate-500 text-slate-100 flex items-center justify-center touch-none"
        aria-label="Jump"
      >
        <ArrowUp className="w-6 h-6" />
      </button>

      <button
        type="button"
        style={{
          transform: `translate(${crouchOffset.x}px, ${crouchOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) return startDragButton('crouch', e);
          const next = !crouching;
          setCrouching(next);
          virtualControlsRef.current.crouching = next;
        }}
        onPointerMove={moveDragButton}
        onPointerUp={endDragButton}
        className={`pointer-events-auto absolute bottom-10 right-32 w-12 h-12 rounded-full border flex items-center justify-center touch-none ${
          crouching
            ? 'bg-sky-500 text-slate-950 border-sky-300'
            : 'bg-[#0B1220]/85 text-slate-200 border-slate-600'
        }`}
        aria-label="Crouch"
      >
        <ChevronDown className="w-5 h-5" />
      </button>

      <button
        type="button"
        style={{
          transform: `translate(${reloadOffset.x}px, ${reloadOffset.y}px) scale(${hudScale})`,
        }}
        onPointerDown={(e) => {
          if (editMode) return startDragButton('reload', e);
          virtualControlsRef.current.reloadPressed = true;
        }}
        onPointerMove={moveDragButton}
        onPointerUp={endDragButton}
        className="pointer-events-auto absolute bottom-44 right-24 w-11 h-11 rounded-full bg-[#0B1220]/85 border border-slate-600 text-slate-200 flex items-center justify-center touch-none"
        aria-label="Reload"
      >
        <RotateCw className="w-4 h-4" />
      </button>
    </div>
  );
}
