export type GameMode = 'SOLO' | 'DUO' | 'SQUAD' | 'TRAINING';
export type WeatherMode = 'CLEAR' | 'OVERCAST' | 'RAIN' | 'DUSK';
export type TimeOfDayMode = 'DAY' | 'SUNSET' | 'NIGHT' | 'CYCLE';
export type GraphicsPreset = 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';
export type OnlineStatus = 'online' | 'in_lobby' | 'in_match' | 'offline';
export type OperativeGender = 'male' | 'female';

export interface AvatarConfig {
  gender: OperativeGender;
  skinId: string;
  outfitId: string;
  hairId: string;
  accessoryId: string;
  parachuteId: string;
}

export type WeaponId = 'VX_ASSAULT' | 'SPECTRE_SMG' | 'APEX_SNIPER' | 'PULSE_SHOTGUN';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  category: 'ASSAULT' | 'SMG' | 'SNIPER' | 'SHOTGUN';
  damage: number;
  fireRateMs: number;
  range: number;
  magSize: number;
  reloadMs: number;
  spread: number;
  pellets: number;
  tracerColor: string;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  VX_ASSAULT: {
    id: 'VX_ASSAULT',
    name: 'VX-47 Pulse Carbine',
    category: 'ASSAULT',
    damage: 22,
    fireRateMs: 120,
    range: 170,
    magSize: 30,
    reloadMs: 1600,
    spread: 0.018,
    pellets: 1,
    tracerColor: '#38BDF8',
  },
  SPECTRE_SMG: {
    id: 'SPECTRE_SMG',
    name: 'Spectre-9 Arc SMG',
    category: 'SMG',
    damage: 15,
    fireRateMs: 75,
    range: 95,
    magSize: 36,
    reloadMs: 1300,
    spread: 0.032,
    pellets: 1,
    tracerColor: '#F59E0B',
  },
  APEX_SNIPER: {
    id: 'APEX_SNIPER',
    name: 'Apex-L9 Rail Rifle',
    category: 'SNIPER',
    damage: 78,
    fireRateMs: 950,
    range: 340,
    magSize: 6,
    reloadMs: 2200,
    spread: 0.002,
    pellets: 1,
    tracerColor: '#60A5FA',
  },
  PULSE_SHOTGUN: {
    id: 'PULSE_SHOTGUN',
    name: 'Nova-12 Scatter',
    category: 'SHOTGUN',
    damage: 14,
    fireRateMs: 650,
    range: 45,
    magSize: 8,
    reloadMs: 1800,
    spread: 0.075,
    pellets: 6,
    tracerColor: '#FBBF24',
  },
};

export type LootType = 'WEAPON' | 'MEDKIT' | 'SHIELD_CELL' | 'AMMO_PACK';

export interface LootItemState {
  id: string;
  type: LootType;
  weaponId?: WeaponId;
  amount: number;
  x: number;
  y: number;
  z: number;
}

export interface PlayerWeaponSlot {
  weaponId: WeaponId;
  ammoInMag: number;
  reserveAmmo: number;
}

export type PlayerPosture = 'AIRCRAFT' | 'SKYDIVE' | 'PARACHUTE' | 'STAND' | 'CROUCH' | 'ELIMINATED';

export interface NetPlayerState {
  id: string;
  uid: string;
  username: string;
  teamId: number;
  avatar: AvatarConfig;
  isDrone?: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  health: number;
  shield: number;
  posture: PlayerPosture;
  sprinting: boolean;
  activeWeapon: WeaponId | null;
  weapons: PlayerWeaponSlot[];
  medkits: number;
  shieldCells: number;
  eliminations: number;
  damageDealt: number;
  reloadingUntil: number;
}

export interface SafeZoneState {
  phase: number;
  centerX: number;
  centerZ: number;
  radius: number;
  targetCenterX: number;
  targetCenterZ: number;
  targetRadius: number;
  nextShrinkAt: number;
  shrinking: boolean;
  damagePerSecond: number;
}

export interface PlaneState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  progress: number;
}

export interface RoomMember {
  clientId: string;
  uid: string;
  username: string;
  avatar: AvatarConfig;
  ready: boolean;
  teamId: number;
  isHost: boolean;
}

export interface RoomInfo {
  roomId: string;
  code: string;
  hostClientId: string;
  mode: GameMode;
  weather: WeatherMode;
  timeOfDay: TimeOfDayMode;
  maxPlayers: number;
  status: 'WAITING' | 'IN_MATCH';
  members: RoomMember[];
}

export interface MatchResultSummary {
  matchId: string;
  mode: GameMode;
  placement: number;
  totalPlayers: number;
  eliminations: number;
  damageDealt: number;
  survivalSeconds: number;
  xpEarned: number;
  creditsEarned: number;
  winnerName: string;
  weather: WeatherMode;
}

export interface OnlineOperativePresence {
  clientId: string;
  uid: string;
  username: string;
  status: OnlineStatus;
  roomCode?: string;
}

export interface CosmeticItem {
  id: string;
  slot: 'skin' | 'outfit' | 'hair' | 'accessory' | 'parachute';
  name: string;
  price: number;
  primaryColor: string;
  secondaryColor: string;
  rarity: 'STANDARD' | 'TACTICAL' | 'APEX';
}

export const COSMETIC_CATALOG: CosmeticItem[] = [
  // Skins
  { id: 'skin_obsidian', slot: 'skin', name: 'Obsidian Spec', price: 0, primaryColor: '#1E293B', secondaryColor: '#38BDF8', rarity: 'STANDARD' },
  { id: 'skin_gold_shadow', slot: 'skin', name: 'Gilded Shadow', price: 450, primaryColor: '#18181B', secondaryColor: '#F59E0B', rarity: 'APEX' },
  { id: 'skin_arctic_cobalt', slot: 'skin', name: 'Arctic Cobalt', price: 300, primaryColor: '#CBD5E1', secondaryColor: '#0284C7', rarity: 'TACTICAL' },
  { id: 'skin_crimson_vanguard', slot: 'skin', name: 'Crimson Vanguard', price: 400, primaryColor: '#27272A', secondaryColor: '#EF4444', rarity: 'APEX' },
  // Outfits
  { id: 'outfit_recon', slot: 'outfit', name: 'Recon Tac-Vest', price: 0, primaryColor: '#334155', secondaryColor: '#0F172A', rarity: 'STANDARD' },
  { id: 'outfit_stealth_exo', slot: 'outfit', name: 'Shadow Exo-Rig', price: 500, primaryColor: '#0F172A', secondaryColor: '#F59E0B', rarity: 'APEX' },
  { id: 'outfit_alpine', slot: 'outfit', name: 'Alpine Brigand', price: 320, primaryColor: '#475569', secondaryColor: '#38BDF8', rarity: 'TACTICAL' },
  // Hairstyles
  { id: 'hair_tactical_fade', slot: 'hair', name: 'Tactical Fade', price: 0, primaryColor: '#18181B', secondaryColor: '#27272A', rarity: 'STANDARD' },
  { id: 'hair_silver_undercut', slot: 'hair', name: 'Silver Undercut', price: 180, primaryColor: '#CBD5E1', secondaryColor: '#64748B', rarity: 'TACTICAL' },
  { id: 'hair_amber_braid', slot: 'hair', name: 'Amber Sweep', price: 220, primaryColor: '#92400E', secondaryColor: '#D97706', rarity: 'TACTICAL' },
  // Accessories
  { id: 'acc_none', slot: 'accessory', name: 'No Helmet Visor', price: 0, primaryColor: '#334155', secondaryColor: '#38BDF8', rarity: 'STANDARD' },
  { id: 'acc_visor_blue', slot: 'accessory', name: 'Arc Optics Visor', price: 260, primaryColor: '#0F172A', secondaryColor: '#38BDF8', rarity: 'TACTICAL' },
  { id: 'acc_helm_gold', slot: 'accessory', name: 'Sovereign Tac-Helm', price: 550, primaryColor: '#111827', secondaryColor: '#F59E0B', rarity: 'APEX' },
  // Parachutes
  { id: 'chute_shadow', slot: 'parachute', name: 'Shadow Wing', price: 0, primaryColor: '#0F172A', secondaryColor: '#38BDF8', rarity: 'STANDARD' },
  { id: 'chute_solar', slot: 'parachute', name: 'Solar Flare Canopy', price: 350, primaryColor: '#1E293B', secondaryColor: '#F59E0B', rarity: 'APEX' },
];
