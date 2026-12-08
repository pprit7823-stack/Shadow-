import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  type AvatarConfig,
  type GameMode,
  type LootItemState,
  type MatchResultSummary,
  type NetPlayerState,
  type OnlineOperativePresence,
  type OnlineStatus,
  type PlaneState,
  type RoomInfo,
  type RoomMember,
  type SafeZoneState,
  type TimeOfDayMode,
  type WeaponId,
  type WeatherMode,
  WEAPON_SPECS,
} from './src/shared/gameTypes.ts';
import {
  WORLD_COLLIDERS,
  generateInitialLootSpawns,
  getWalkableHeight,
  resolveHorizontalCollision,
} from './src/shared/islandData.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  uid: string;
  username: string;
  avatar: AvatarConfig;
  status: OnlineStatus;
  roomId: string | null;
  matchId: string | null;
  queueMode: Exclude<GameMode, 'TRAINING'> | null;
}

interface ActiveMatch {
  matchId: string;
  mode: GameMode;
  weather: WeatherMode;
  timeOfDay: TimeOfDayMode;
  startedAt: number;
  ended: boolean;
  plane: PlaneState;
  planeStart: { x: number; z: number };
  planeEnd: { x: number; z: number };
  players: Map<string, NetPlayerState>;
  loot: Map<string, LootItemState>;
  safeZone: SafeZoneState;
  lastFireAt: Map<string, number>;
  lastZoneTickAt: number;
  lastDroneUpdateAt: number;
  eliminationOrder: string[];
}

const DEFAULT_AVATAR: AvatarConfig = {
  gender: 'male',
  skinId: 'skin_obsidian',
  outfitId: 'outfit_recon',
  hairId: 'hair_tactical_fade',
  accessoryId: 'acc_none',
  parachuteId: 'chute_shadow',
};

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, RoomInfo>();
const matches = new Map<string, ActiveMatch>();
const matchmakingQueues: Record<Exclude<GameMode, 'TRAINING'>, string[]> = {
  SOLO: [],
  DUO: [],
  SQUAD: [],
};
const queueCountdowns: Record<Exclude<GameMode, 'TRAINING'>, number | null> = {
  SOLO: null,
  DUO: null,
  SQUAD: null,
};

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SHD-';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function sendJson(ws: WebSocket, type: string, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

function broadcastPresence() {
  const list: OnlineOperativePresence[] = [];
  for (const c of clients.values()) {
    const room = c.roomId ? rooms.get(c.roomId) : undefined;
    list.push({
      clientId: c.clientId,
      uid: c.uid,
      username: c.username,
      status: c.status,
      roomCode: room?.code,
    });
  }
  for (const c of clients.values()) {
    sendJson(c.ws, 'presence:list', { operatives: list });
  }
}

function broadcastQueueState(mode: Exclude<GameMode, 'TRAINING'>) {
  const q = matchmakingQueues[mode];
  const payload = {
    mode,
    count: q.length,
    countdown: queueCountdowns[mode],
    players: q.map((cid) => clients.get(cid)?.username || 'Operative'),
  };
  for (const cid of q) {
    const c = clients.get(cid);
    if (c) sendJson(c.ws, 'matchmaking:status', payload);
  }
}

function broadcastRoom(room: RoomInfo) {
  for (const m of room.members) {
    const c = clients.get(m.clientId);
    if (c) sendJson(c.ws, 'room:state', room);
  }
}

function removeFromQueue(client: ConnectedClient) {
  if (!client.queueMode) return;
  const mode = client.queueMode;
  matchmakingQueues[mode] = matchmakingQueues[mode].filter((id) => id !== client.clientId);
  if (matchmakingQueues[mode].length < 2) {
    queueCountdowns[mode] = null;
  }
  client.queueMode = null;
  broadcastQueueState(mode);
}

function leaveRoom(client: ConnectedClient) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  client.status = client.matchId ? 'in_match' : 'in_lobby';
  if (!room) return;

  room.members = room.members.filter((m) => m.clientId !== client.clientId);
  if (room.members.length === 0) {
    rooms.delete(room.roomId);
  } else {
    if (room.hostClientId === client.clientId) {
      room.hostClientId = room.members[0].clientId;
      room.members[0].isHost = true;
    }
    broadcastRoom(room);
  }
  sendJson(client.ws, 'room:left', { roomId: room.roomId });
  broadcastPresence();
}

function rayIntersectsAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const checkAxis = (o: number, d: number, minB: number, maxB: number): boolean => {
    if (Math.abs(d) < 1e-6) {
      return o >= minB && o <= maxB;
    }
    let t1 = (minB - o) / d;
    let t2 = (maxB - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(ox, dx, minX, maxX)) return null;
  if (!checkAxis(oy, dy, minY, maxY)) return null;
  if (!checkAxis(oz, dz, minZ, maxZ)) return null;
  return tmin;
}

function findOcclusionDistance(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number {
  let closest = maxDist;
  for (const box of WORLD_COLLIDERS) {
    const t = rayIntersectsAabb(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      closest,
      box.minX,
      box.maxX,
      box.baseY,
      box.topY,
      box.minZ,
      box.maxZ,
    );
    if (t !== null && t < closest) {
      closest = t;
    }
  }
  // Terrain march occlusion check (coarse 4m steps)
  const step = 4;
  for (let d = step; d < closest; d += step) {
    const px = ox + dx * d;
    const py = oy + dy * d;
    const pz = oz + dz * d;
    if (py < getWalkableHeight(px, pz) + 0.15) {
      closest = d;
      break;
    }
  }
  return closest;
}

function createMatch(
  participants: ConnectedClient[],
  mode: GameMode,
  weather: WeatherMode,
  timeOfDay: TimeOfDayMode,
): ActiveMatch {
  const matchId = makeId('match');
  const angle = Math.random() * Math.PI * 2;
  const startX = Math.cos(angle) * 440;
  const startZ = Math.sin(angle) * 440;
  const endX = -startX;
  const endZ = -startZ;
  const planeYaw = Math.atan2(endX - startX, endZ - startZ);

  const players = new Map<string, NetPlayerState>();
  const teamSize = mode === 'DUO' ? 2 : mode === 'SQUAD' ? 4 : 1;

  participants.forEach((client, index) => {
    const teamId = Math.floor(index / teamSize) + 1;
    client.matchId = matchId;
    client.status = 'in_match';
    client.queueMode = null;

    players.set(client.clientId, {
      id: client.clientId,
      uid: client.uid,
      username: client.username,
      teamId,
      avatar: client.avatar,
      isDrone: false,
      x: startX,
      y: 165,
      z: startZ,
      yaw: planeYaw,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      health: 100,
      shield: 50,
      posture: 'AIRCRAFT',
      sprinting: false,
      activeWeapon: null,
      weapons: [],
      medkits: 1,
      shieldCells: 1,
      eliminations: 0,
      damageDealt: 0,
      reloadingUntil: 0,
    });
  });

  // In Tactical Training mode (clearly labeled solo training), spawn automated Aegis Security Drones on the island
  if (mode === 'TRAINING') {
    const droneCoords: Array<[number, number, string]> = [
      [-135, -125, 'AEGIS-DRONE-01'],
      [-150, -148, 'AEGIS-DRONE-02'],
      [158, -142, 'AEGIS-DRONE-03'],
      [-235, -12, 'AEGIS-DRONE-04'],
      [245, -18, 'AEGIS-DRONE-05'],
      [-20, 238, 'AEGIS-DRONE-06'],
      [160, 120, 'AEGIS-DRONE-07'],
      [0, -255, 'AEGIS-DRONE-08'],
    ];
    droneCoords.forEach(([dx, dz, label], idx) => {
      const groundY = getWalkableHeight(dx, dz);
      players.set(`drone_${idx}`, {
        id: `drone_${idx}`,
        uid: `drone_${idx}`,
        username: label,
        teamId: 100 + idx,
        avatar: DEFAULT_AVATAR,
        isDrone: true,
        x: dx,
        y: groundY,
        z: dz,
        yaw: 0,
        pitch: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        health: 90,
        shield: 40,
        posture: 'STAND',
        sprinting: false,
        activeWeapon: 'VX_ASSAULT',
        weapons: [{ weaponId: 'VX_ASSAULT', ammoInMag: 30, reserveAmmo: 999 }],
        medkits: 0,
        shieldCells: 0,
        eliminations: 0,
        damageDealt: 0,
        reloadingUntil: 0,
      });
    });
  }

  const lootMap = new Map<string, LootItemState>();
  for (const item of generateInitialLootSpawns()) {
    lootMap.set(item.id, item);
  }

  const now = Date.now();
  const match: ActiveMatch = {
    matchId,
    mode,
    weather,
    timeOfDay,
    startedAt: now,
    ended: false,
    plane: {
      active: true,
      x: startX,
      y: 165,
      z: startZ,
      yaw: planeYaw,
      progress: 0,
    },
    planeStart: { x: startX, z: startZ },
    planeEnd: { x: endX, z: endZ },
    players,
    loot: lootMap,
    safeZone: {
      phase: 1,
      centerX: (Math.random() - 0.5) * 60,
      centerZ: (Math.random() - 0.5) * 60,
      radius: 460,
      targetCenterX: (Math.random() - 0.5) * 110,
      targetCenterZ: (Math.random() - 0.5) * 110,
      targetRadius: 270,
      nextShrinkAt: now + 22000,
      shrinking: false,
      damagePerSecond: 3,
    },
    lastFireAt: new Map(),
    lastZoneTickAt: now,
    lastDroneUpdateAt: now,
    eliminationOrder: [],
  };

  matches.set(matchId, match);

  const initialLootArray = Array.from(lootMap.values());
  const initialPlayers = Array.from(players.values());

  for (const client of participants) {
    sendJson(client.ws, 'match:started', {
      matchId,
      yourId: client.clientId,
      mode,
      weather,
      timeOfDay,
      plane: match.plane,
      safeZone: match.safeZone,
      players: initialPlayers,
      loot: initialLootArray,
    });
  }

  broadcastPresence();
  return match;
}

function finalizeMatch(match: ActiveMatch, winnerTeamId: number | null) {
  if (match.ended) return;
  match.ended = true;

  const humanPlayers = Array.from(match.players.values()).filter((p) => !p.isDrone);
  const totalCombatants = Array.from(match.players.values()).length;
  const winners = Array.from(match.players.values()).filter(
    (p) => p.posture !== 'ELIMINATED' && (winnerTeamId === null || p.teamId === winnerTeamId),
  );
  const winnerName = winners[0]?.username || 'Shadow Operative';
  const survivalSeconds = Math.max(1, Math.round((Date.now() - match.startedAt) / 1000));

  for (const hp of humanPlayers) {
    const client = clients.get(hp.id);
    let placement = 1;
    if (hp.posture === 'ELIMINATED') {
      const elimIdx = match.eliminationOrder.indexOf(hp.id);
      placement = elimIdx >= 0 ? Math.max(2, totalCombatants - elimIdx) : totalCombatants;
    }

    const xpEarned =
      (placement === 1 ? 250 : Math.max(30, 160 - placement * 12)) +
      hp.eliminations * 65 +
      Math.round(hp.damageDealt * 0.25);
    const creditsEarned = (placement === 1 ? 180 : 45) + hp.eliminations * 35;

    const summary: MatchResultSummary = {
      matchId: match.matchId,
      mode: match.mode,
      placement,
      totalPlayers: totalCombatants,
      eliminations: hp.eliminations,
      damageDealt: Math.round(hp.damageDealt),
      survivalSeconds,
      xpEarned,
      creditsEarned,
      winnerName,
      weather: match.weather,
    };

    if (client) {
      client.matchId = null;
      client.status = 'in_lobby';
      sendJson(client.ws, 'match:ended', summary);
    }
  }

  setTimeout(() => {
    matches.delete(match.matchId);
    broadcastPresence();
  }, 4000);
}

function checkMatchVictory(match: ActiveMatch) {
  if (match.ended) return;
  const aliveHumans = Array.from(match.players.values()).filter(
    (p) => !p.isDrone && p.posture !== 'ELIMINATED',
  );
  const aliveDrones = Array.from(match.players.values()).filter(
    (p) => p.isDrone && p.posture !== 'ELIMINATED',
  );

  if (match.mode === 'TRAINING') {
    if (aliveHumans.length === 0) {
      finalizeMatch(match, null);
    } else if (aliveDrones.length === 0) {
      finalizeMatch(match, aliveHumans[0].teamId);
    }
    return;
  }

  // Real PvP match: check distinct alive teams when match started with >=2 teams
  const totalHumanTeams = new Set(
    Array.from(match.players.values())
      .filter((p) => !p.isDrone)
      .map((p) => p.teamId),
  ).size;

  const aliveTeams = new Set(aliveHumans.map((p) => p.teamId));
  if (totalHumanTeams >= 2 && aliveTeams.size <= 1) {
    const winTeam = aliveTeams.size === 1 ? Array.from(aliveTeams)[0] : null;
    finalizeMatch(match, winTeam);
  } else if (totalHumanTeams === 1 && aliveHumans.length === 0) {
    finalizeMatch(match, null);
  }
}

function applyDamage(
  match: ActiveMatch,
  target: NetPlayerState,
  attacker: NetPlayerState | null,
  rawDamage: number,
  sourceLabel: string,
) {
  if (target.posture === 'ELIMINATED' || match.ended) return;
  let remaining = rawDamage;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, remaining);
    target.shield = Math.max(0, target.shield - absorbed);
    remaining -= absorbed;
  }
  if (remaining > 0) {
    target.health = Math.max(0, target.health - remaining);
  }
  if (attacker && attacker.id !== target.id) {
    attacker.damageDealt += rawDamage;
  }

  if (target.health <= 0) {
    target.health = 0;
    target.posture = 'ELIMINATED';
    match.eliminationOrder.push(target.id);
    if (attacker && attacker.id !== target.id) {
      attacker.eliminations += 1;
    }

    // Drop target's active weapon as loot
    if (target.activeWeapon) {
      const dropId = makeId('drop');
      const groundY = getWalkableHeight(target.x, target.z);
      const dropped: LootItemState = {
        id: dropId,
        type: 'WEAPON',
        weaponId: target.activeWeapon,
        amount: 1,
        x: target.x,
        y: groundY,
        z: target.z,
      };
      match.loot.set(dropId, dropped);
      broadcastToMatch(match, 'loot:spawned', dropped);
    }

    broadcastToMatch(match, 'player:eliminated', {
      victimId: target.id,
      victimName: target.username,
      attackerId: attacker?.id || null,
      attackerName: attacker?.username || sourceLabel,
    });
    checkMatchVictory(match);
  }
}

function broadcastToMatch(match: ActiveMatch, type: string, payload: unknown) {
  for (const p of match.players.values()) {
    if (p.isDrone) continue;
    const c = clients.get(p.id);
    if (c) sendJson(c.ws, type, payload);
  }
}

// 20Hz authoritative match & matchmaking tick
setInterval(() => {
  const now = Date.now();

  // Matchmaking countdowns
  for (const mode of ['SOLO', 'DUO', 'SQUAD'] as const) {
    const q = matchmakingQueues[mode];
    if (q.length >= 2) {
      if (queueCountdowns[mode] === null) {
        queueCountdowns[mode] = 6;
        broadcastQueueState(mode);
      } else {
        // Decrement once per second (~every 20 ticks via timestamp check? Let's use fractional 0.05s!)
        queueCountdowns[mode] = Math.max(0, (queueCountdowns[mode] ?? 6) - 0.05);
        if (Math.abs((queueCountdowns[mode] ?? 0) % 1) < 0.06) {
          broadcastQueueState(mode);
        }
        if ((queueCountdowns[mode] ?? 0) <= 0) {
          const batchIds = q.splice(0, mode === 'SOLO' ? 16 : 16);
          queueCountdowns[mode] = null;
          const participants = batchIds
            .map((id) => clients.get(id))
            .filter((c): c is ConnectedClient => Boolean(c));
          if (participants.length >= 2) {
            createMatch(participants, mode, 'CLEAR', 'CYCLE');
          }
          broadcastQueueState(mode);
        }
      }
    }
  }

  // Active matches simulation
  for (const match of matches.values()) {
    if (match.ended) continue;

    // 1. Transport aircraft flyover (24 seconds total across island)
    if (match.plane.active) {
      match.plane.progress = Math.min(1, (now - match.startedAt) / 22000);
      match.plane.x = match.planeStart.x + (match.planeEnd.x - match.planeStart.x) * match.plane.progress;
      match.plane.z = match.planeStart.z + (match.planeEnd.z - match.planeStart.z) * match.plane.progress;

      for (const p of match.players.values()) {
        if (p.posture === 'AIRCRAFT') {
          p.x = match.plane.x;
          p.y = match.plane.y;
          p.z = match.plane.z;
          if (match.plane.progress >= 0.96) {
            p.posture = 'PARACHUTE';
            p.vy = -6.5;
          }
        }
      }
      if (match.plane.progress >= 1) {
        match.plane.active = false;
      }
    }

    // 2. Safe Zone phases
    const sz = match.safeZone;
    if (!sz.shrinking && now >= sz.nextShrinkAt && sz.phase <= 4) {
      sz.shrinking = true;
    }
    if (sz.shrinking) {
      const shrinkSpeed = 5.5 * 0.05; // 5.5m/s
      const dr = sz.radius - sz.targetRadius;
      if (dr <= shrinkSpeed) {
        sz.radius = sz.targetRadius;
        sz.centerX = sz.targetCenterX;
        sz.centerZ = sz.targetCenterZ;
        sz.shrinking = false;
        sz.phase += 1;
        if (sz.phase <= 4) {
          sz.targetRadius = Math.max(18, Math.round(sz.radius * 0.55));
          sz.targetCenterX = sz.centerX + (Math.random() - 0.5) * (sz.radius * 0.35);
          sz.targetCenterZ = sz.centerZ + (Math.random() - 0.5) * (sz.radius * 0.35);
          sz.nextShrinkAt = now + 24000;
          sz.damagePerSecond = sz.phase * 3 + 2;
        }
      } else {
        const frac = shrinkSpeed / Math.max(1, dr);
        sz.radius -= shrinkSpeed;
        sz.centerX += (sz.targetCenterX - sz.centerX) * frac;
        sz.centerZ += (sz.targetCenterZ - sz.centerZ) * frac;
      }
    }

    // 3. Storm damage tick every 1000ms
    if (now - match.lastZoneTickAt >= 1000) {
      match.lastZoneTickAt = now;
      for (const p of match.players.values()) {
        if (p.posture === 'ELIMINATED' || p.posture === 'AIRCRAFT') continue;
        const distFromZone = Math.hypot(p.x - sz.centerX, p.z - sz.centerZ);
        if (distFromZone > sz.radius) {
          applyDamage(match, p, null, sz.damagePerSecond, 'Shadow Storm');
        }
      }
    }

    // 4. Tactical Security Drones AI (Training mode only)
    if (match.mode === 'TRAINING' && now - match.lastDroneUpdateAt >= 200) {
      const dt = (now - match.lastDroneUpdateAt) / 1000;
      match.lastDroneUpdateAt = now;
      const humans = Array.from(match.players.values()).filter(
        (p) => !p.isDrone && p.posture !== 'ELIMINATED' && p.posture !== 'AIRCRAFT',
      );
      for (const drone of match.players.values()) {
        if (!drone.isDrone || drone.posture === 'ELIMINATED') continue;
        let nearest: NetPlayerState | null = null;
        let bestDist = 78;
        for (const h of humans) {
          const d = Math.hypot(h.x - drone.x, h.z - drone.z);
          if (d < bestDist) {
            bestDist = d;
            nearest = h;
          }
        }
        if (nearest) {
          const dx = nearest.x - drone.x;
          const dz = nearest.z - drone.z;
          drone.yaw = Math.atan2(dx, dz);
          if (bestDist > 18) {
            const nx = drone.x + (dx / bestDist) * 3.8 * dt;
            const nz = drone.z + (dz / bestDist) * 3.8 * dt;
            const resolved = resolveHorizontalCollision(nx, nz, 0.7);
            drone.x = resolved.x;
            drone.z = resolved.z;
            drone.y = getWalkableHeight(drone.x, drone.z);
          }
          const lastShot = match.lastFireAt.get(drone.id) || 0;
          if (now - lastShot >= 1450) {
            match.lastFireAt.set(drone.id, now);
            const aimX = dx / Math.max(1, bestDist);
            const aimY = (nearest.y + 1.2 - (drone.y + 1.4)) / Math.max(1, bestDist);
            const aimZ = dz / Math.max(1, bestDist);
            const occDist = findOcclusionDistance(
              drone.x,
              drone.y + 1.4,
              drone.z,
              aimX,
              aimY,
              aimZ,
              bestDist,
            );
            if (occDist >= bestDist - 1.2) {
              const hitRoll = Math.random() < 0.42;
              broadcastToMatch(match, 'combat:tracer', {
                from: { x: drone.x, y: drone.y + 1.4, z: drone.z },
                to: {
                  x: nearest.x + (hitRoll ? 0 : (Math.random() - 0.5) * 2.5),
                  y: nearest.y + 1.2,
                  z: nearest.z + (hitRoll ? 0 : (Math.random() - 0.5) * 2.5),
                },
                color: '#F59E0B',
                shooterId: drone.id,
              });
              if (hitRoll) {
                applyDamage(match, nearest, drone, 8, drone.username);
              }
            }
          }
        } else {
          // Gentle patrol circle
          const t = now * 0.0007 + Number(drone.id.split('_')[1] || 0);
          const nx = drone.x + Math.cos(t) * 2.1 * dt;
          const nz = drone.z + Math.sin(t) * 2.1 * dt;
          const resolved = resolveHorizontalCollision(nx, nz, 0.7);
          drone.x = resolved.x;
          drone.z = resolved.z;
          drone.y = getWalkableHeight(drone.x, drone.z);
          drone.yaw = Math.atan2(Math.cos(t), Math.sin(t));
        }
      }
    }

    // 5. Broadcast authoritative snapshot to match clients
    broadcastToMatch(match, 'match:snapshot', {
      serverTime: now,
      elapsedSeconds: Math.floor((now - match.startedAt) / 1000),
      plane: match.plane,
      safeZone: match.safeZone,
      players: Array.from(match.players.values()),
    });
  }
}, 50);

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      onlineOperatives: clients.size,
      activeRooms: rooms.size,
      activeMatches: matches.size,
    });
  });

  app.get('/api/lobby-stats', (_req, res) => {
    res.json({
      onlineOperatives: clients.size,
      activeRooms: rooms.size,
      activeMatches: matches.size,
      queues: {
        SOLO: matchmakingQueues.SOLO.length,
        DUO: matchmakingQueues.DUO.length,
        SQUAD: matchmakingQueues.SQUAD.length,
      },
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = makeId('op');
    const client: ConnectedClient = {
      clientId,
      ws,
      uid: clientId,
      username: `Shadow_${clientId.slice(-4).toUpperCase()}`,
      avatar: { ...DEFAULT_AVATAR },
      status: 'in_lobby',
      roomId: null,
      matchId: null,
      queueMode: null,
    };
    clients.set(clientId, client);
    sendJson(ws, 'session:welcome', { clientId });
    broadcastPresence();

    ws.on('message', (raw) => {
      let msg: { type?: string; payload?: Record<string, unknown> };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const type = msg.type;
      const p = msg.payload || {};

      if (type === 'auth:identify') {
        if (typeof p.uid === 'string' && p.uid.length > 0 && p.uid.length <= 128) {
          client.uid = p.uid;
        }
        if (typeof p.username === 'string' && p.username.trim().length >= 2) {
          client.username = p.username.trim().slice(0, 24);
        }
        if (p.avatar && typeof p.avatar === 'object') {
          client.avatar = { ...client.avatar, ...(p.avatar as Partial<AvatarConfig>) };
        }
        broadcastPresence();
        return;
      }

      if (type === 'matchmaking:join') {
        const mode = p.mode === 'DUO' || p.mode === 'SQUAD' ? p.mode : 'SOLO';
        removeFromQueue(client);
        leaveRoom(client);
        client.queueMode = mode;
        matchmakingQueues[mode].push(client.clientId);
        broadcastQueueState(mode);
        return;
      }

      if (type === 'matchmaking:leave') {
        removeFromQueue(client);
        return;
      }

      if (type === 'match:start_training') {
        removeFromQueue(client);
        leaveRoom(client);
        const weather = (['CLEAR', 'OVERCAST', 'RAIN', 'DUSK'].includes(String(p.weather))
          ? p.weather
          : 'CLEAR') as WeatherMode;
        const timeOfDay = (['DAY', 'SUNSET', 'NIGHT', 'CYCLE'].includes(String(p.timeOfDay))
          ? p.timeOfDay
          : 'CYCLE') as TimeOfDayMode;
        createMatch([client], 'TRAINING', weather, timeOfDay);
        return;
      }

      if (type === 'room:create') {
        removeFromQueue(client);
        leaveRoom(client);
        const mode = (['SOLO', 'DUO', 'SQUAD'].includes(String(p.mode)) ? p.mode : 'SQUAD') as GameMode;
        const weather = (['CLEAR', 'OVERCAST', 'RAIN', 'DUSK'].includes(String(p.weather))
          ? p.weather
          : 'CLEAR') as WeatherMode;
        const timeOfDay = (['DAY', 'SUNSET', 'NIGHT', 'CYCLE'].includes(String(p.timeOfDay))
          ? p.timeOfDay
          : 'CYCLE') as TimeOfDayMode;
        const roomId = makeId('room');
        const room: RoomInfo = {
          roomId,
          code: makeRoomCode(),
          hostClientId: client.clientId,
          mode,
          weather,
          timeOfDay,
          maxPlayers: mode === 'SOLO' ? 16 : mode === 'DUO' ? 16 : 16,
          status: 'WAITING',
          members: [
            {
              clientId: client.clientId,
              uid: client.uid,
              username: client.username,
              avatar: client.avatar,
              ready: true,
              teamId: 1,
              isHost: true,
            },
          ],
        };
        rooms.set(roomId, room);
        client.roomId = roomId;
        broadcastRoom(room);
        broadcastPresence();
        return;
      }

      if (type === 'room:join') {
        const code = String(p.code || '').trim().toUpperCase();
        const targetRoom = Array.from(rooms.values()).find(
          (r) => r.code === code || r.roomId === String(p.roomId || ''),
        );
        if (!targetRoom) {
          sendJson(ws, 'room:error', { message: 'Room code not found.' });
          return;
        }
        if (targetRoom.status !== 'WAITING') {
          sendJson(ws, 'room:error', { message: 'Match already in progress in that room.' });
          return;
        }
        if (targetRoom.members.length >= targetRoom.maxPlayers) {
          sendJson(ws, 'room:error', { message: 'Room is full.' });
          return;
        }
        removeFromQueue(client);
        leaveRoom(client);
        client.roomId = targetRoom.roomId;
        const member: RoomMember = {
          clientId: client.clientId,
          uid: client.uid,
          username: client.username,
          avatar: client.avatar,
          ready: false,
          teamId: targetRoom.members.length + 1,
          isHost: false,
        };
        targetRoom.members.push(member);
        broadcastRoom(targetRoom);
        broadcastPresence();
        return;
      }

      if (type === 'room:leave') {
        leaveRoom(client);
        return;
      }

      if (type === 'room:ready') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room) return;
        const m = room.members.find((x) => x.clientId === client.clientId);
        if (m) {
          m.ready = Boolean(p.ready);
          broadcastRoom(room);
        }
        return;
      }

      if (type === 'room:config') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room || room.hostClientId !== client.clientId) return;
        if (p.mode === 'SOLO' || p.mode === 'DUO' || p.mode === 'SQUAD') room.mode = p.mode;
        if (p.weather === 'CLEAR' || p.weather === 'OVERCAST' || p.weather === 'RAIN' || p.weather === 'DUSK') {
          room.weather = p.weather;
        }
        if (p.timeOfDay === 'DAY' || p.timeOfDay === 'SUNSET' || p.timeOfDay === 'NIGHT' || p.timeOfDay === 'CYCLE') {
          room.timeOfDay = p.timeOfDay;
        }
        broadcastRoom(room);
        return;
      }

      if (type === 'room:invite') {
        const targetUid = String(p.targetUid || '');
        const room = client.roomId ? rooms.get(client.roomId) : null;
        if (!room || !targetUid) return;
        for (const c of clients.values()) {
          if (c.uid === targetUid) {
            sendJson(c.ws, 'room:invited', {
              fromUsername: client.username,
              roomCode: room.code,
              mode: room.mode,
            });
          }
        }
        return;
      }

      if (type === 'room:start') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room || room.hostClientId !== client.clientId) return;
        const participants = room.members
          .map((m) => clients.get(m.clientId))
          .filter((c): c is ConnectedClient => Boolean(c));
        if (participants.length === 0) return;
        room.status = 'IN_MATCH';
        // If single player launches a Custom Room solo, run as Solo Custom or Training if requested
        const effectiveMode: GameMode = participants.length === 1 && p.includeDrones ? 'TRAINING' : room.mode;
        createMatch(participants, effectiveMode, room.weather, room.timeOfDay);
        rooms.delete(room.roomId);
        for (const c of participants) c.roomId = null;
        return;
      }

      // In-match authoritative actions
      if (!client.matchId) return;
      const match = matches.get(client.matchId);
      if (!match || match.ended) return;
      const player = match.players.get(client.clientId);
      if (!player || player.posture === 'ELIMINATED') return;

      if (type === 'player:eject') {
        if (player.posture === 'AIRCRAFT') {
          player.posture = 'SKYDIVE';
          player.x = match.plane.x;
          player.y = match.plane.y - 2;
          player.z = match.plane.z;
          player.vy = -12;
        }
        return;
      }

      if (type === 'player:deploy_chute') {
        if (player.posture === 'SKYDIVE') {
          player.posture = 'PARACHUTE';
        }
        return;
      }

      if (type === 'player:input') {
        if (player.posture === 'AIRCRAFT') return;
        const x = Number(p.x);
        const y = Number(p.y);
        const z = Number(p.z);
        const yaw = Number(p.yaw);
        const pitch = Number(p.pitch);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

        // Server-side speed/bounds validation
        const dx = x - player.x;
        const dz = z - player.z;
        const horizDist = Math.hypot(dx, dz);
        const maxHorizStep = player.posture === 'SKYDIVE' || player.posture === 'PARACHUTE' ? 3.5 : 1.65;
        let clampedX = x;
        let clampedZ = z;
        if (horizDist > maxHorizStep) {
          clampedX = player.x + (dx / horizDist) * maxHorizStep;
          clampedZ = player.z + (dz / horizDist) * maxHorizStep;
        }

        const resolved = resolveHorizontalCollision(clampedX, clampedZ, 0.55);
        const groundY = getWalkableHeight(resolved.x, resolved.z);
        player.x = resolved.x;
        player.z = resolved.z;

        if (player.posture === 'SKYDIVE' || player.posture === 'PARACHUTE') {
          player.y = Math.max(groundY, Math.min(player.y + 0.5, y));
          if (player.y <= groundY + 0.25) {
            player.y = groundY;
            player.posture = 'STAND';
          } else if (p.posture === 'PARACHUTE') {
            player.posture = 'PARACHUTE';
          }
        } else {
          player.y = Math.max(groundY, Math.min(groundY + 12, y));
          if (p.posture === 'CROUCH' || p.posture === 'STAND') {
            player.posture = p.posture;
          }
        }
        if (Number.isFinite(yaw)) player.yaw = yaw;
        if (Number.isFinite(pitch)) player.pitch = Math.max(-1.45, Math.min(1.45, pitch));
        player.sprinting = Boolean(p.sprinting);
        return;
      }

      if (type === 'loot:pickup') {
        if (player.posture === 'AIRCRAFT' || player.posture === 'SKYDIVE') return;
        const lootId = String(p.lootId || '');
        const item = match.loot.get(lootId);
        if (!item) return;
        const dist = Math.hypot(item.x - player.x, item.z - player.z);
        if (dist > 4.8) return;

        match.loot.delete(lootId);
        if (item.type === 'WEAPON' && item.weaponId) {
          const spec = WEAPON_SPECS[item.weaponId];
          const existingSlot = player.weapons.find((w) => w.weaponId === item.weaponId);
          if (existingSlot) {
            existingSlot.reserveAmmo += spec.magSize * 2;
          } else {
            if (player.weapons.length >= 2) {
              player.weapons[1] = {
                weaponId: item.weaponId,
                ammoInMag: spec.magSize,
                reserveAmmo: spec.magSize * 2,
              };
            } else {
              player.weapons.push({
                weaponId: item.weaponId,
                ammoInMag: spec.magSize,
                reserveAmmo: spec.magSize * 2,
              });
            }
          }
          player.activeWeapon = item.weaponId;
        } else if (item.type === 'MEDKIT') {
          player.medkits = Math.min(5, player.medkits + 1);
        } else if (item.type === 'SHIELD_CELL') {
          player.shieldCells = Math.min(5, player.shieldCells + 1);
        } else if (item.type === 'AMMO_PACK') {
          for (const w of player.weapons) {
            w.reserveAmmo += item.amount;
          }
        }
        broadcastToMatch(match, 'loot:picked', { lootId, byId: player.id });
        return;
      }

      if (type === 'weapon:switch') {
        const wId = p.weaponId as WeaponId;
        if (player.weapons.some((w) => w.weaponId === wId)) {
          player.activeWeapon = wId;
        }
        return;
      }

      if (type === 'item:use') {
        if (p.kind === 'MEDKIT' && player.medkits > 0 && player.health < 100) {
          player.medkits -= 1;
          player.health = Math.min(100, player.health + 50);
        } else if (p.kind === 'SHIELD_CELL' && player.shieldCells > 0 && player.shield < 100) {
          player.shieldCells -= 1;
          player.shield = Math.min(100, player.shield + 45);
        }
        return;
      }

      if (type === 'weapon:reload') {
        if (!player.activeWeapon) return;
        const slot = player.weapons.find((w) => w.weaponId === player.activeWeapon);
        if (!slot || slot.reserveAmmo <= 0) return;
        const spec = WEAPON_SPECS[slot.weaponId];
        const needed = spec.magSize - slot.ammoInMag;
        if (needed <= 0) return;
        const load = Math.min(needed, slot.reserveAmmo);
        slot.ammoInMag += load;
        slot.reserveAmmo -= load;
        player.reloadingUntil = Date.now() + spec.reloadMs;
        return;
      }

      if (type === 'weapon:fire') {
        if (player.posture === 'AIRCRAFT' || player.posture === 'SKYDIVE' || player.posture === 'PARACHUTE') return;
        if (!player.activeWeapon) return;
        const slot = player.weapons.find((w) => w.weaponId === player.activeWeapon);
        if (!slot || slot.ammoInMag <= 0) return;
        const now = Date.now();
        if (now < player.reloadingUntil) return;
        const spec = WEAPON_SPECS[slot.weaponId];
        const lastShot = match.lastFireAt.get(player.id) || 0;
        if (now - lastShot < spec.fireRateMs * 0.8) return;

        match.lastFireAt.set(player.id, now);
        slot.ammoInMag -= 1;

        const dirObj = p.dir as { x?: number; y?: number; z?: number } | undefined;
        const rawDx = Number(dirObj?.x ?? 0);
        const rawDy = Number(dirObj?.y ?? 0);
        const rawDz = Number(dirObj?.z ?? 1);
        const len = Math.hypot(rawDx, rawDy, rawDz) || 1;
        const baseDx = rawDx / len;
        const baseDy = rawDy / len;
        const baseDz = rawDz / len;

        const eyeH = player.posture === 'CROUCH' ? 1.05 : 1.55;
        const ox = player.x;
        const oy = player.y + eyeH;
        const oz = player.z;

        for (let pel = 0; pel < spec.pellets; pel++) {
          const dx = baseDx + (Math.random() - 0.5) * spec.spread;
          const dy = baseDy + (Math.random() - 0.5) * spec.spread;
          const dz = baseDz + (Math.random() - 0.5) * spec.spread;
          const plen = Math.hypot(dx, dy, dz) || 1;
          const ndx = dx / plen;
          const ndy = dy / plen;
          const ndz = dz / plen;

          const maxReach = findOcclusionDistance(ox, oy, oz, ndx, ndy, ndz, spec.range);
          let hitTarget: NetPlayerState | null = null;
          let hitDist = maxReach;

          for (const candidate of match.players.values()) {
            if (candidate.id === player.id) continue;
            if (candidate.teamId === player.teamId && match.mode !== 'SOLO') continue;
            if (candidate.posture === 'ELIMINATED' || candidate.posture === 'AIRCRAFT') continue;

            const tx = candidate.x;
            const ty = candidate.y + (candidate.posture === 'CROUCH' ? 0.65 : 1.05);
            const tz = candidate.z;

            const vx = tx - ox;
            const vy = ty - oy;
            const vz = tz - oz;
            const proj = vx * ndx + vy * ndy + vz * ndz;
            if (proj <= 0.4 || proj >= hitDist) continue;

            const cx = ox + ndx * proj - tx;
            const cy = oy + ndy * proj - ty;
            const cz = oz + ndz * proj - tz;
            const radialSq = cx * cx + cz * cz;
            if (radialSq <= 0.72 * 0.72 && Math.abs(cy) <= 1.05) {
              hitDist = proj;
              hitTarget = candidate;
            }
          }

          broadcastToMatch(match, 'combat:tracer', {
            from: { x: ox, y: oy - 0.15, z: oz },
            to: { x: ox + ndx * hitDist, y: oy + ndy * hitDist, z: oz + ndz * hitDist },
            color: spec.tracerColor,
            shooterId: player.id,
          });

          if (hitTarget) {
            applyDamage(match, hitTarget, player, spec.damage, player.username);
            sendJson(ws, 'combat:hitmarker', {
              targetId: hitTarget.id,
              damage: spec.damage,
              eliminated: hitTarget.posture === 'ELIMINATED',
            });
          }
        }
        return;
      }

      if (type === 'match:leave') {
        player.posture = 'ELIMINATED';
        match.eliminationOrder.push(player.id);
        client.matchId = null;
        client.status = 'in_lobby';
        checkMatchVictory(match);
        broadcastPresence();
      }
    });

    ws.on('close', () => {
      removeFromQueue(client);
      leaveRoom(client);
      if (client.matchId) {
        const match = matches.get(client.matchId);
        if (match) {
          const p = match.players.get(client.clientId);
          if (p && p.posture !== 'ELIMINATED') {
            p.posture = 'ELIMINATED';
            match.eliminationOrder.push(p.id);
            checkMatchVictory(match);
          }
        }
      }
      clients.delete(clientId);
      broadcastPresence();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SHADOW STRIKE server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
