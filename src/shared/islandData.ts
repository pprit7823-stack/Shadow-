import type { LootType, WeaponId } from './gameTypes.ts';

export const ISLAND_RADIUS = 470;
export const WORLD_HALF_EXTENT = 900;
export const WATER_LEVEL = 0;

export interface PoiDefinition {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  kind: 'CITY' | 'VILLAGE' | 'FOREST' | 'MOUNTAIN' | 'INDUSTRIAL' | 'AIRPORT' | 'MILITARY' | 'BRIDGE';
}

export const ISLAND_POIS: PoiDefinition[] = [
  { id: 'apex_metro', name: 'Apex Metro', subtitle: 'Modern City', x: -135, z: -135, radius: 75, kind: 'CITY' },
  { id: 'oakhaven', name: 'Oakhaven', subtitle: 'River Village', x: 165, z: -145, radius: 55, kind: 'VILLAGE' },
  { id: 'timber_mill', name: 'Timber Mill', subtitle: 'Logging Hamlet', x: -210, z: 140, radius: 50, kind: 'VILLAGE' },
  { id: 'whispering_pines', name: 'Whispering Pines', subtitle: 'Dense Forest', x: 175, z: 135, radius: 85, kind: 'FOREST' },
  { id: 'iron_ridge', name: 'Iron Ridge', subtitle: 'Highland Peaks', x: 5, z: -275, radius: 85, kind: 'MOUNTAIN' },
  { id: 'foundry_sector', name: 'Foundry Sector', subtitle: 'Industrial Zone', x: -245, z: -15, radius: 68, kind: 'INDUSTRIAL' },
  { id: 'rustwing_airfield', name: 'Rustwing Airfield', subtitle: 'Abandoned Airport', x: 255, z: -15, radius: 78, kind: 'AIRPORT' },
  { id: 'bastion_outpost', name: 'Bastion Outpost', subtitle: 'Tactical Compound', x: -20, z: 245, radius: 68, kind: 'MILITARY' },
  { id: 'west_bridge', name: 'West Truss Bridge', subtitle: 'Serpent Crossing', x: -120, z: 0, radius: 30, kind: 'BRIDGE' },
  { id: 'east_bridge', name: 'East Truss Bridge', subtitle: 'Serpent Crossing', x: 115, z: 0, radius: 30, kind: 'BRIDGE' },
];

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  baseY: number;
  kind: 'BUILDING' | 'WALL' | 'CONTAINER' | 'HANGAR' | 'BUNKER' | 'SILO';
  color?: string;
}

export function riverCenterZ(x: number): number {
  return Math.sin(x * 0.011) * 34 + Math.cos(x * 0.005) * 14 - 8;
}

function hash2D(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x: number, z: number): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    val += amp * smoothNoise(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return val;
}

/**
 * Deterministic terrain height shared between server-authoritative physics and client 3D mesh.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x * 0.96, z * 1.03);
  const coastEdge = ISLAND_RADIUS - 35 + Math.sin(Math.atan2(z, x) * 5) * 24 + Math.cos(Math.atan2(z, x) * 3) * 18;
  const islandMask = Math.max(0, Math.min(1, (coastEdge - distFromCenter) / 68));

  if (islandMask <= 0.001) {
    return -5.2;
  }

  let h = (fbm(x * 0.0065 + 11.3, z * 0.0065 + 4.7) - 0.32) * 14;
  h += (fbm(x * 0.02 + 2.1, z * 0.02 + 8.4) - 0.5) * 3.5;

  // Iron Ridge mountain massif in the north
  const ridgeDist = Math.hypot((x - 5) * 0.85, (z + 275) * 1.15);
  if (ridgeDist < 130) {
    const t = 1 - ridgeDist / 130;
    h += t * t * 32;
  }

  // Secondary western hill near Foundry/Timber
  const hillDist = Math.hypot(x + 270, z - 220);
  if (hillDist < 95) {
    const t = 1 - hillDist / 95;
    h += t * t * 18;
  }

  // Flatten POI plateaus gently so buildings sit cleanly on ground
  const flattenZones: Array<{ x: number; z: number; r: number; target: number }> = [
    { x: -135, z: -135, r: 72, target: 4.5 }, // Apex Metro
    { x: 165, z: -145, r: 52, target: 4.2 },  // Oakhaven
    { x: -210, z: 140, r: 46, target: 4.0 },  // Timber Mill
    { x: -245, z: -15, r: 64, target: 3.6 },  // Foundry
    { x: 255, z: -15, r: 80, target: 3.2 },   // Rustwing Airfield
    { x: -20, z: 245, r: 66, target: 5.0 },   // Bastion Outpost
  ];
  for (const fz of flattenZones) {
    const d = Math.hypot(x - fz.x, z - fz.z);
    if (d < fz.r) {
      const blend = Math.pow(1 - d / fz.r, 1.5);
      h = h * (1 - blend * 0.88) + fz.target * (blend * 0.88);
    }
  }

  // Base elevation on island
  h = Math.max(1.2, h + 3.0) * islandMask - 5.2 * (1 - islandMask);

  // Carve Serpent River channel
  const rz = riverCenterZ(x);
  const riverHalfWidth = 17 + Math.sin(x * 0.025) * 3.5;
  const distRiver = Math.abs(z - rz);
  if (distRiver < riverHalfWidth + 14 && Math.abs(x) < ISLAND_RADIUS - 15) {
    const t = Math.max(0, 1 - distRiver / (riverHalfWidth + 14));
    const carve = t * t * 8.4;
    h = Math.min(h, Math.max(-2.6, h - carve));
    if (distRiver < riverHalfWidth * 0.72) {
      h = Math.min(h, -2.4);
    }
  }

  return h;
}

/**
 * Bridge deck height override so players can walk smoothly across both bridges.
 */
export function getWalkableHeight(x: number, z: number): number {
  const terrainH = getTerrainHeight(x, z);
  const bridgeXs = [-120, 115];
  for (const bx of bridgeXs) {
    const rz = riverCenterZ(bx);
    if (Math.abs(x - bx) <= 6.2 && Math.abs(z - rz) <= 32) {
      const distFromMid = Math.abs(z - rz);
      const deckH = distFromMid <= 20 ? 3.4 : 3.4 - ((distFromMid - 20) / 12) * 1.4;
      return Math.max(terrainH, deckH);
    }
  }
  return terrainH;
}

export function generateWorldColliders(): ColliderBox[] {
  const boxes: ColliderBox[] = [];
  const addBox = (
    id: string,
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    kind: ColliderBox['kind'],
    color?: string,
  ) => {
    const baseY = getTerrainHeight(cx, cz);
    boxes.push({
      id,
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      baseY,
      topY: baseY + h,
      kind,
      color,
    });
  };

  // 1. Apex Metro (Modern City)
  addBox('city_tower_nw', -160, -160, 18, 18, 28, 'BUILDING', '#334155');
  addBox('city_tower_ne', -110, -162, 20, 16, 34, 'BUILDING', '#1E293B');
  addBox('city_plaza_hub', -135, -132, 22, 14, 16, 'BUILDING', '#475569');
  addBox('city_tower_sw', -164, -108, 16, 20, 22, 'BUILDING', '#334155');
  addBox('city_tower_se', -106, -110, 16, 16, 19, 'BUILDING', '#1E293B');

  // 2. Oakhaven Village
  addBox('oak_house_1', 148, -162, 10, 9, 6.2, 'BUILDING', '#7C5A43');
  addBox('oak_house_2', 178, -158, 11, 8, 5.8, 'BUILDING', '#8A664C');
  addBox('oak_barn', 165, -130, 14, 10, 7.5, 'BUILDING', '#6E3B33');
  addBox('oak_house_3', 145, -132, 9, 9, 5.6, 'BUILDING', '#7A5B47');

  // 3. Timber Mill
  addBox('mill_hall', -212, 142, 16, 10, 7.5, 'BUILDING', '#6B4F3B');
  addBox('mill_cabin_1', -192, 126, 9, 8, 5.4, 'BUILDING', '#7D5C43');
  addBox('mill_cabin_2', -228, 158, 9, 8, 5.4, 'BUILDING', '#7D5C43');

  // 4. Foundry Sector (Industrial Zone)
  addBox('foundry_warehouse_1', -260, -28, 22, 14, 11, 'HANGAR', '#475569');
  addBox('foundry_warehouse_2', -232, 12, 20, 12, 10, 'HANGAR', '#334155');
  addBox('foundry_silo_1', -215, -35, 9, 9, 16, 'SILO', '#64748B');
  addBox('foundry_silo_2', -215, -20, 9, 9, 16, 'SILO', '#64748B');
  addBox('foundry_cont_1', -255, 6, 8, 3.2, 3.2, 'CONTAINER', '#B45309');
  addBox('foundry_cont_2', -266, -4, 8, 3.2, 3.2, 'CONTAINER', '#0369A1');

  // 5. Rustwing Airfield (Abandoned Airport)
  addBox('air_hangar_1', 238, -44, 24, 18, 11.5, 'HANGAR', '#475569');
  addBox('air_hangar_2', 274, -44, 24, 18, 11.5, 'HANGAR', '#334155');
  addBox('air_tower', 225, 16, 9, 9, 22, 'BUILDING', '#64748B');
  addBox('air_terminal', 265, 22, 24, 12, 8.5, 'BUILDING', '#475569');

  // 6. Bastion Outpost (Military-style Fictional Area)
  addBox('bastion_hq', -20, 246, 20, 16, 10.5, 'BUNKER', '#3F4A3C');
  addBox('bastion_bunker_w', -52, 232, 12, 10, 6.2, 'BUNKER', '#4B5548');
  addBox('bastion_bunker_e', 14, 232, 12, 10, 6.2, 'BUNKER', '#4B5548');
  addBox('bastion_radar', -18, 274, 10, 10, 14, 'BUILDING', '#334155');

  // 7. Iron Ridge Watchtower
  addBox('ridge_outpost', 5, -275, 11, 11, 12, 'BUNKER', '#475569');

  return boxes;
}

export const WORLD_COLLIDERS: ColliderBox[] = generateWorldColliders();

export function resolveHorizontalCollision(x: number, z: number, radius = 0.65): { x: number; z: number } {
  let nx = x;
  let nz = z;

  // Keep inside outer world ocean boundary
  const maxBound = ISLAND_RADIUS + 55;
  const dist = Math.hypot(nx, nz);
  if (dist > maxBound) {
    nx = (nx / dist) * maxBound;
    nz = (nz / dist) * maxBound;
  }

  for (const box of WORLD_COLLIDERS) {
    const minX = box.minX - radius;
    const maxX = box.maxX + radius;
    const minZ = box.minZ - radius;
    const maxZ = box.maxZ + radius;
    if (nx > minX && nx < maxX && nz > minZ && nz < maxZ) {
      const dxLeft = nx - minX;
      const dxRight = maxX - nx;
      const dzTop = nz - minZ;
      const dzBottom = maxZ - nz;
      const minOverlap = Math.min(dxLeft, dxRight, dzTop, dzBottom);
      if (minOverlap === dxLeft) nx = minX;
      else if (minOverlap === dxRight) nx = maxX;
      else if (minOverlap === dzTop) nz = minZ;
      else nz = maxZ;
    }
  }

  return { x: nx, z: nz };
}

export function generateInitialLootSpawns(): Array<{
  id: string;
  type: LootType;
  weaponId?: WeaponId;
  amount: number;
  x: number;
  y: number;
  z: number;
}> {
  const loot: Array<{
    id: string;
    type: LootType;
    weaponId?: WeaponId;
    amount: number;
    x: number;
    y: number;
    z: number;
  }> = [];

  const weaponCycle: WeaponId[] = ['VX_ASSAULT', 'SPECTRE_SMG', 'PULSE_SHOTGUN', 'APEX_SNIPER'];
  let idx = 0;

  for (const poi of ISLAND_POIS) {
    if (poi.kind === 'BRIDGE') continue;
    const count = poi.kind === 'CITY' || poi.kind === 'MILITARY' || poi.kind === 'AIRPORT' ? 9 : 6;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (idx * 0.37);
      const dist = 12 + (i % 3) * (poi.radius * 0.28);
      const rawX = poi.x + Math.cos(angle) * dist;
      const rawZ = poi.z + Math.sin(angle) * dist;
      const pos = resolveHorizontalCollision(rawX, rawZ, 1.4);
      const y = getWalkableHeight(pos.x, pos.z);
      if (y < 0.2) continue;

      const roll = idx % 5;
      if (roll === 0 || roll === 1) {
        const wId = weaponCycle[idx % weaponCycle.length];
        loot.push({
          id: `loot_${idx}`,
          type: 'WEAPON',
          weaponId: wId,
          amount: 1,
          x: pos.x,
          y,
          z: pos.z,
        });
      } else if (roll === 2) {
        loot.push({ id: `loot_${idx}`, type: 'MEDKIT', amount: 1, x: pos.x, y, z: pos.z });
      } else if (roll === 3) {
        loot.push({ id: `loot_${idx}`, type: 'SHIELD_CELL', amount: 1, x: pos.x, y, z: pos.z });
      } else {
        loot.push({ id: `loot_${idx}`, type: 'AMMO_PACK', amount: 30, x: pos.x, y, z: pos.z });
      }
      idx++;
    }
  }

  return loot;
}
