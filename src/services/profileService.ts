import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  type AvatarConfig,
  type GraphicsPreset,
  type MatchResultSummary,
  type OnlineStatus,
} from '../shared/gameTypes.ts';
import { OperationType, db, handleFirestoreError } from './firebaseClient.ts';

export interface PlayerProfileData {
  uid: string;
  username: string;
  email: string;
  isGuest: boolean;
  level: number;
  xp: number;
  wins: number;
  matchesPlayed: number;
  eliminations: number;
  top10s: number;
  onlineStatus: OnlineStatus;
  currentRoomId: string;
  discoverable: boolean;
  avatar: AvatarConfig;
  credits: number;
  unlockedItems: string[];
  achievements: string[];
  dailyRewardStreak: number;
  lastDailyClaimDay: string;
  graphicsPreset: GraphicsPreset;
  hudScale: number;
}

export interface FriendEntry {
  uid: string;
  username: string;
  level: number;
  wins: number;
  onlineStatus: OnlineStatus;
  currentRoomId: string;
  friendshipId: string;
}

export interface IncomingFriendRequest {
  id: string;
  fromUid: string;
  fromUsername: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'declined';
}

export interface StoredMatchRecord {
  matchId: string;
  mode: string;
  placement: number;
  totalPlayers: number;
  eliminations: number;
  damageDealt: number;
  survivalSeconds: number;
  xpEarned: number;
  creditsEarned: number;
  weather: string;
  createdAtMs: number;
}

export const DEFAULT_UNLOCKED_ITEMS = [
  'skin_obsidian',
  'outfit_recon',
  'hair_tactical_fade',
  'acc_none',
  'chute_shadow',
];

export const DEFAULT_AVATAR: AvatarConfig = {
  gender: 'male',
  skinId: 'skin_obsidian',
  outfitId: 'outfit_recon',
  hairId: 'hair_tactical_fade',
  accessoryId: 'acc_none',
  parachuteId: 'chute_shadow',
};

const GUEST_STORAGE_KEY = 'shadow_strike_guest_profile_v1';
const GUEST_MATCHES_KEY = 'shadow_strike_guest_matches_v1';

export function xpForNextLevel(level: number): number {
  return 250 + (level - 1) * 180;
}

export function computeLevelAndXp(currentLevel: number, currentXp: number, earnedXp: number): { level: number; xp: number } {
  let lvl = currentLevel;
  let xp = currentXp + earnedXp;
  while (xp >= xpForNextLevel(lvl) && lvl < 500) {
    xp -= xpForNextLevel(lvl);
    lvl += 1;
  }
  return { level: lvl, xp };
}

export function createGuestProfile(customName?: string): PlayerProfileData {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PlayerProfileData;
      if (customName && customName.trim().length >= 2) {
        parsed.username = sanitizeUsername(customName);
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(parsed));
      }
      return parsed;
    }
  } catch {
    // ignore storage errors
  }

  const uid = `guest_${Math.random().toString(36).slice(2, 10)}`;
  const profile: PlayerProfileData = {
    uid,
    username: sanitizeUsername(customName || `Ghost_${uid.slice(-4).toUpperCase()}`),
    email: '',
    isGuest: true,
    level: 1,
    xp: 0,
    wins: 0,
    matchesPlayed: 0,
    eliminations: 0,
    top10s: 0,
    onlineStatus: 'in_lobby',
    currentRoomId: '',
    discoverable: false,
    avatar: { ...DEFAULT_AVATAR },
    credits: 350,
    unlockedItems: [...DEFAULT_UNLOCKED_ITEMS],
    achievements: ['FIRST_DEPLOY'],
    dailyRewardStreak: 0,
    lastDailyClaimDay: '',
    graphicsPreset: 'HIGH',
    hudScale: 1,
  };
  saveGuestProfile(profile);
  return profile;
}

export function saveGuestProfile(profile: PlayerProfileData) {
  try {
    localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export function sanitizeUsername(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'ShadowOperative';
}

export async function loadOrCreateFirebaseProfile(user: User): Promise<PlayerProfileData> {
  const uid = user.uid;
  const publicPath = `publicProfiles/${uid}`;
  const privatePath = `users/${uid}/private/account`;

  let pubSnap;
  try {
    pubSnap = await getDoc(doc(db, 'publicProfiles', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, publicPath);
  }

  let privSnap;
  try {
    privSnap = await getDoc(doc(db, 'users', uid, 'private', 'account'));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, privatePath);
  }

  const defaultName = sanitizeUsername(user.displayName || user.email?.split('@')[0] || 'ShadowOperative');

  if (!pubSnap.exists()) {
    const publicPayload = {
      uid,
      username: defaultName,
      level: 1,
      xp: 0,
      wins: 0,
      matchesPlayed: 0,
      eliminations: 0,
      top10s: 0,
      onlineStatus: 'in_lobby' as OnlineStatus,
      currentRoomId: '',
      discoverable: true,
      gender: DEFAULT_AVATAR.gender,
      skinId: DEFAULT_AVATAR.skinId,
      outfitId: DEFAULT_AVATAR.outfitId,
      hairId: DEFAULT_AVATAR.hairId,
      accessoryId: DEFAULT_AVATAR.accessoryId,
      parachuteId: DEFAULT_AVATAR.parachuteId,
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'publicProfiles', uid), publicPayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, publicPath);
    }
  }

  if (!privSnap.exists()) {
    const privatePayload = {
      uid,
      email: (user.email || '').slice(0, 160),
      credits: 400,
      unlockedItems: [...DEFAULT_UNLOCKED_ITEMS],
      achievements: ['FIRST_DEPLOY'],
      dailyRewardStreak: 0,
      lastDailyClaimDay: '',
      graphicsPreset: 'HIGH' as GraphicsPreset,
      hudScale: 1.0,
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid, 'private', 'account'), privatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, privatePath);
    }
  }

  const pubData = pubSnap.exists() ? pubSnap.data() : null;
  const privData = privSnap.exists() ? privSnap.data() : null;

  return {
    uid,
    username: pubData?.username || defaultName,
    email: privData?.email ?? user.email ?? '',
    isGuest: false,
    level: pubData?.level ?? 1,
    xp: pubData?.xp ?? 0,
    wins: pubData?.wins ?? 0,
    matchesPlayed: pubData?.matchesPlayed ?? 0,
    eliminations: pubData?.eliminations ?? 0,
    top10s: pubData?.top10s ?? 0,
    onlineStatus: 'in_lobby',
    currentRoomId: pubData?.currentRoomId ?? '',
    discoverable: pubData?.discoverable ?? true,
    avatar: {
      gender: pubData?.gender || DEFAULT_AVATAR.gender,
      skinId: pubData?.skinId || DEFAULT_AVATAR.skinId,
      outfitId: pubData?.outfitId || DEFAULT_AVATAR.outfitId,
      hairId: pubData?.hairId || DEFAULT_AVATAR.hairId,
      accessoryId: pubData?.accessoryId || DEFAULT_AVATAR.accessoryId,
      parachuteId: pubData?.parachuteId || DEFAULT_AVATAR.parachuteId,
    },
    credits: privData?.credits ?? 400,
    unlockedItems: privData?.unlockedItems ?? [...DEFAULT_UNLOCKED_ITEMS],
    achievements: privData?.achievements ?? ['FIRST_DEPLOY'],
    dailyRewardStreak: privData?.dailyRewardStreak ?? 0,
    lastDailyClaimDay: privData?.lastDailyClaimDay ?? '',
    graphicsPreset: privData?.graphicsPreset ?? 'HIGH',
    hudScale: privData?.hudScale ?? 1.0,
  };
}

export async function updatePublicIdentity(profile: PlayerProfileData): Promise<void> {
  if (profile.isGuest) {
    saveGuestProfile(profile);
    return;
  }
  const path = `publicProfiles/${profile.uid}`;
  try {
    await updateDoc(doc(db, 'publicProfiles', profile.uid), {
      username: sanitizeUsername(profile.username),
      onlineStatus: profile.onlineStatus,
      currentRoomId: profile.currentRoomId.slice(0, 32),
      discoverable: profile.discoverable,
      gender: profile.avatar.gender,
      skinId: profile.avatar.skinId,
      outfitId: profile.avatar.outfitId,
      hairId: profile.avatar.hairId,
      accessoryId: profile.avatar.accessoryId,
      parachuteId: profile.avatar.parachuteId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePrivateEconomy(profile: PlayerProfileData): Promise<void> {
  if (profile.isGuest) {
    saveGuestProfile(profile);
    return;
  }
  const path = `users/${profile.uid}/private/account`;
  try {
    await updateDoc(doc(db, 'users', profile.uid, 'private', 'account'), {
      credits: Math.max(0, Math.min(10000000, Math.floor(profile.credits))),
      unlockedItems: profile.unlockedItems.slice(0, 100),
      achievements: profile.achievements.slice(0, 50),
      dailyRewardStreak: Math.max(0, Math.min(365, profile.dailyRewardStreak)),
      lastDailyClaimDay: profile.lastDailyClaimDay.slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePrivateSettings(profile: PlayerProfileData): Promise<void> {
  if (profile.isGuest) {
    saveGuestProfile(profile);
    return;
  }
  const path = `users/${profile.uid}/private/account`;
  try {
    await updateDoc(doc(db, 'users', profile.uid, 'private', 'account'), {
      graphicsPreset: profile.graphicsPreset,
      hudScale: Math.max(0.5, Math.min(2.0, Number(profile.hudScale.toFixed(2)))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordCompletedMatch(
  profile: PlayerProfileData,
  result: MatchResultSummary,
): Promise<PlayerProfileData> {
  const { level, xp } = computeLevelAndXp(profile.level, profile.xp, result.xpEarned);
  const newWins = profile.wins + (result.placement === 1 ? 1 : 0);
  const newMatches = profile.matchesPlayed + 1;
  const newElims = profile.eliminations + result.eliminations;
  const newTop10s = profile.top10s + (result.placement <= 10 ? 1 : 0);
  const newCredits = profile.credits + result.creditsEarned;

  const achievements = new Set(profile.achievements);
  if (result.placement === 1) achievements.add('FIRST_VICTORY');
  if (newElims >= 5) achievements.add('SHARPSHOOTER_5');
  if (newMatches >= 3) achievements.add('VETERAN_3');
  if (level >= 3) achievements.add('RISING_SHADOW');

  const updated: PlayerProfileData = {
    ...profile,
    level,
    xp,
    wins: newWins,
    matchesPlayed: newMatches,
    eliminations: newElims,
    top10s: newTop10s,
    credits: newCredits,
    achievements: Array.from(achievements),
    onlineStatus: 'in_lobby',
  };

  if (profile.isGuest) {
    saveGuestProfile(updated);
    try {
      const existingRaw = localStorage.getItem(GUEST_MATCHES_KEY);
      const list: StoredMatchRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
      list.unshift({
        matchId: result.matchId,
        mode: result.mode,
        placement: result.placement,
        totalPlayers: result.totalPlayers,
        eliminations: result.eliminations,
        damageDealt: result.damageDealt,
        survivalSeconds: result.survivalSeconds,
        xpEarned: result.xpEarned,
        creditsEarned: result.creditsEarned,
        weather: result.weather,
        createdAtMs: Date.now(),
      });
      localStorage.setItem(GUEST_MATCHES_KEY, JSON.stringify(list.slice(0, 20)));
    } catch {
      // ignore
    }
    return updated;
  }

  const safeMatchId = result.matchId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await setDoc(doc(db, 'matches', safeMatchId), {
      matchId: safeMatchId,
      ownerId: profile.uid,
      mode: result.mode,
      placement: Math.max(1, Math.min(100, result.placement)),
      totalPlayers: Math.max(1, Math.min(100, result.totalPlayers)),
      eliminations: Math.max(0, Math.min(100, result.eliminations)),
      damageDealt: Math.max(0, Math.min(50000, result.damageDealt)),
      survivalSeconds: Math.max(0, Math.min(7200, result.survivalSeconds)),
      xpEarned: Math.max(0, Math.min(10000, result.xpEarned)),
      creditsEarned: Math.max(0, Math.min(10000, result.creditsEarned)),
      weather: result.weather,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `matches/${safeMatchId}`);
  }

  try {
    await updateDoc(doc(db, 'publicProfiles', profile.uid), {
      level: updated.level,
      xp: updated.xp,
      wins: updated.wins,
      matchesPlayed: updated.matchesPlayed,
      eliminations: updated.eliminations,
      top10s: updated.top10s,
      onlineStatus: 'in_lobby',
      currentRoomId: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `publicProfiles/${profile.uid}`);
  }

  await updatePrivateEconomy(updated);
  return updated;
}

export async function fetchMatchHistory(profile: PlayerProfileData): Promise<StoredMatchRecord[]> {
  if (profile.isGuest) {
    try {
      const raw = localStorage.getItem(GUEST_MATCHES_KEY);
      return raw ? (JSON.parse(raw) as StoredMatchRecord[]) : [];
    } catch {
      return [];
    }
  }

  try {
    const q = query(
      collection(db, 'matches'),
      where('ownerId', '==', profile.uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        matchId: data.matchId,
        mode: data.mode,
        placement: data.placement,
        totalPlayers: data.totalPlayers,
        eliminations: data.eliminations,
        damageDealt: data.damageDealt,
        survivalSeconds: data.survivalSeconds,
        xpEarned: data.xpEarned,
        creditsEarned: data.creditsEarned,
        weather: data.weather,
        createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'matches');
  }
}

export async function searchOperatives(myUid: string): Promise<Array<{ uid: string; username: string; level: number; onlineStatus: OnlineStatus }>> {
  try {
    const q = query(
      collection(db, 'publicProfiles'),
      where('discoverable', '==', true),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data())
      .filter((d) => d.uid !== myUid)
      .map((d) => ({
        uid: String(d.uid),
        username: String(d.username),
        level: Number(d.level || 1),
        onlineStatus: (d.onlineStatus as OnlineStatus) || 'offline',
      }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicProfiles');
  }
}

export async function fetchFriendsAndRequests(myUid: string): Promise<{
  friends: FriendEntry[];
  incoming: IncomingFriendRequest[];
}> {
  try {
    const fsQuery = query(
      collection(db, 'friendships'),
      where('participants', 'array-contains', myUid),
      limit(30),
    );
    const fsSnap = await getDocs(fsQuery);
    const friends: FriendEntry[] = [];

    for (const d of fsSnap.docs) {
      const data = d.data();
      const otherUid = (data.participants as string[]).find((id) => id !== myUid);
      if (!otherUid) continue;
      const otherSnap = await getDoc(doc(db, 'publicProfiles', otherUid));
      if (otherSnap.exists()) {
        const od = otherSnap.data();
        friends.push({
          uid: otherUid,
          username: String(od.username),
          level: Number(od.level || 1),
          wins: Number(od.wins || 0),
          onlineStatus: (od.onlineStatus as OnlineStatus) || 'offline',
          currentRoomId: String(od.currentRoomId || ''),
          friendshipId: d.id,
        });
      }
    }

    const reqQuery = query(
      collection(db, 'friendRequests'),
      where('toUid', '==', myUid),
      where('status', '==', 'pending'),
      limit(20),
    );
    const reqSnap = await getDocs(reqQuery);
    const incoming: IncomingFriendRequest[] = reqSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        fromUid: String(data.fromUid),
        fromUsername: String(data.fromUsername),
        toUid: String(data.toUid),
        status: 'pending',
      };
    });

    return { friends, incoming };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'friendships');
  }
}

export async function sendFriendRequest(fromProfile: PlayerProfileData, toUid: string): Promise<void> {
  const reqId = `${fromProfile.uid}_${toUid}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await setDoc(doc(db, 'friendRequests', reqId), {
      fromUid: fromProfile.uid,
      fromUsername: sanitizeUsername(fromProfile.username),
      toUid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `friendRequests/${reqId}`);
  }
}

export async function respondFriendRequest(
  myUid: string,
  req: IncomingFriendRequest,
  accept: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'friendRequests', req.id), {
      status: accept ? 'accepted' : 'declined',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `friendRequests/${req.id}`);
  }

  if (accept) {
    const sorted = [myUid, req.fromUid].sort();
    const fid = `${sorted[0]}_${sorted[1]}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    try {
      await setDoc(doc(db, 'friendships', fid), {
        userA: sorted[0],
        userB: sorted[1],
        participants: sorted,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `friendships/${fid}`);
    }
  }
}

export async function removeFriend(friendshipId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendships', friendshipId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendships/${friendshipId}`);
  }
}
