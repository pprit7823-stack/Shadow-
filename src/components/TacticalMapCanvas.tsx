import { useEffect, useRef } from 'react';
import type { SafeZoneState } from '../shared/gameTypes.ts';
import { ISLAND_POIS, ISLAND_RADIUS, getTerrainHeight } from '../shared/islandData.ts';

interface TacticalMapCanvasProps {
  mode: 'MINIMAP' | 'FULLMAP';
  playerX: number;
  playerZ: number;
  playerYaw: number;
  safeZone: SafeZoneState;
  players: Array<{ id: string; x: number; z: number; teamId: number; isDrone?: boolean; alive: boolean }>;
  yourId: string;
}

// Precompute static island topography image once
let cachedIslandBitmap: HTMLCanvasElement | null = null;
function getIslandBitmap(): HTMLCanvasElement {
  if (cachedIslandBitmap) return cachedIslandBitmap;
  const size = 360;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const extent = ISLAND_RADIUS + 40;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const wx = ((px / size) * 2 - 1) * extent;
      const wz = ((py / size) * 2 - 1) * extent;
      const h = getTerrainHeight(wx, wz);
      const idx = (py * size + px) * 4;
      if (h <= 0) {
        img.data[idx] = 10;
        img.data[idx + 1] = 38;
        img.data[idx + 2] = 62;
      } else if (h < 2) {
        img.data[idx] = 135;
        img.data[idx + 1] = 122;
        img.data[idx + 2] = 94;
      } else if (h > 20) {
        img.data[idx] = 112;
        img.data[idx + 1] = 122;
        img.data[idx + 2] = 136;
      } else {
        const shade = Math.min(30, Math.floor(h * 1.4));
        img.data[idx] = 36 + shade;
        img.data[idx + 1] = 66 + shade;
        img.data[idx + 2] = 44 + shade;
      }
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedIslandBitmap = canvas;
  return canvas;
}

export function TacticalMapCanvas({
  mode,
  playerX,
  playerZ,
  playerYaw,
  safeZone,
  players,
  yourId,
}: TacticalMapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const extent = ISLAND_RADIUS + 40;
    const bitmap = getIslandBitmap();

    ctx.clearRect(0, 0, w, h);

    if (mode === 'MINIMAP') {
      const zoomRange = 175;
      const scale = w / (zoomRange * 2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#0A263E';
      ctx.fillRect(0, 0, w, h);

      // Draw cropped/scaled terrain around player
      const bmpScale = bitmap.width / (extent * 2);
      const sx = (playerX - zoomRange + extent) * bmpScale;
      const sy = (playerZ - zoomRange + extent) * bmpScale;
      const sSize = zoomRange * 2 * bmpScale;
      ctx.drawImage(bitmap, sx, sy, sSize, sSize, 0, 0, w, h);

      const toMini = (wx: number, wz: number) => ({
        x: w / 2 + (wx - playerX) * scale,
        y: h / 2 + (wz - playerZ) * scale,
      });

      // Safe zone circle
      const sz = toMini(safeZone.centerX, safeZone.centerZ);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sz.x, sz.y, safeZone.radius * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Next zone dashed circle
      const nz = toMini(safeZone.targetCenterX, safeZone.targetCenterZ);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(nz.x, nz.y, safeZone.targetRadius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Teammates (never reveal enemies on radar!)
      const me = players.find((p) => p.id === yourId);
      for (const p of players) {
        if (!p.alive || p.id === yourId || !me || p.teamId !== me.teamId) continue;
        const pt = toMini(p.x, p.z);
        ctx.fillStyle = '#34D399';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player directional arrow
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-playerYaw);
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.restore();
    } else {
      // FULLMAP
      const scale = w / (extent * 2);
      ctx.drawImage(bitmap, 0, 0, w, h);

      const toFull = (wx: number, wz: number) => ({
        x: (wx + extent) * scale,
        y: (wz + extent) * scale,
      });

      // Grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 6; i++) {
        const p = (w / 6) * i;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }

      // POI names
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      for (const poi of ISLAND_POIS) {
        const pt = toFull(poi.x, poi.z);
        ctx.fillStyle = 'rgba(7,11,18,0.75)';
        const tw = ctx.measureText(poi.name).width + 10;
        ctx.fillRect(pt.x - tw / 2, pt.y - 9, tw, 17);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillText(poi.name, pt.x, pt.y + 3);
      }

      // Safe zone
      const sz = toFull(safeZone.centerX, safeZone.centerZ);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sz.x, sz.y, safeZone.radius * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Next zone
      const nz = toFull(safeZone.targetCenterX, safeZone.targetCenterZ);
      ctx.save();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(nz.x, nz.y, safeZone.targetRadius * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Player position
      const mePt = toFull(playerX, playerZ);
      ctx.save();
      ctx.translate(mePt.x, mePt.y);
      ctx.rotate(-playerYaw);
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#070B12';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 8);
      ctx.lineTo(0, 4);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }, [mode, playerX, playerZ, playerYaw, safeZone, players, yourId]);

  if (mode === 'MINIMAP') {
    return (
      <canvas
        ref={canvasRef}
        width={156}
        height={156}
        className="rounded-full border-2 border-sky-400/50 bg-[#0A263E] shadow-lg"
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={520}
      height={520}
      className="w-full max-w-[520px] aspect-square rounded-xl border border-slate-700 bg-[#0A263E]"
    />
  );
}
