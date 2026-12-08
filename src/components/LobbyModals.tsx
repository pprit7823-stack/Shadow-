import { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Coins,
  Copy,
  Gift,
  Lock,
  Monitor,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  COSMETIC_CATALOG,
  type GameMode,
  type GraphicsPreset,
  type OnlineOperativePresence,
  type RoomInfo,
  type TimeOfDayMode,
  type WeaponId,
  type WeatherMode,
  WEAPON_SPECS,
} from '../shared/gameTypes.ts';
import {
  type FriendEntry,
  type IncomingFriendRequest,
  type PlayerProfileData,
  type StoredMatchRecord,
  fetchFriendsAndRequests,
  fetchMatchHistory,
  removeFriend,
  respondFriendRequest,
  sanitizeUsername,
  searchOperatives,
  sendFriendRequest,
  xpForNextLevel,
} from '../services/profileService.ts';
import { audioEngine } from '../game/audioEngine.ts';
import { FIREBASE_APP_INFO } from '../services/firebaseClient.ts';

export type LobbyTabId =
  | 'CUSTOMIZE'
  | 'INVENTORY'
  | 'STORE'
  | 'FRIENDS'
  | 'ROOM'
  | 'DAILY'
  | 'PROFILE'
  | 'SETTINGS';

interface LobbyModalProps {
  activeTab: LobbyTabId;
  onClose: () => void;
  profile: PlayerProfileData;
  onUpdateProfile: (next: PlayerProfileData, syncPublic?: boolean, syncEconomy?: boolean, syncSettings?: boolean) => Promise<void>;
  previewWeapon: WeaponId;
  onChangePreviewWeapon: (w: WeaponId) => void;
  onlineOperatives: OnlineOperativePresence[];
  currentRoom: RoomInfo | null;
  roomError: string | null;
  onCreateRoom: (mode: Exclude<GameMode, 'TRAINING'>, weather: WeatherMode, timeOfDay: TimeOfDayMode) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateRoomConfig: (mode: Exclude<GameMode, 'TRAINING'>, weather: WeatherMode, timeOfDay: TimeOfDayMode) => void;
  onStartRoomMatch: (includeDrones: boolean) => void;
  onInviteToRoom: (targetUid: string) => void;
  myClientId: string | null;
  touchHudMode: 'AUTO' | 'ON' | 'OFF';
  onChangeTouchHudMode: (m: 'AUTO' | 'ON' | 'OFF') => void;
  sensitivity: number;
  onChangeSensitivity: (s: number) => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
}

const DAILY_REWARDS = [100, 150, 200, 250, 300, 400, 600];

const ACHIEVEMENT_LABELS: Record<string, { title: string; desc: string }> = {
  FIRST_DEPLOY: { title: 'Shadow Initiate', desc: 'Enlisted in SHADOW STRIKE.' },
  FIRST_VICTORY: { title: 'Shadow Victor', desc: 'Secured #1 placement in a Battle Royale match.' },
  SHARPSHOOTER_5: { title: 'Precision Operative', desc: 'Reached 5 career eliminations.' },
  VETERAN_3: { title: 'Island Veteran', desc: 'Completed 3 Battle Royale deployments.' },
  RISING_SHADOW: { title: 'Rising Shadow', desc: 'Reached Operative Level 3.' },
};

export function LobbyModal({
  activeTab,
  onClose,
  profile,
  onUpdateProfile,
  previewWeapon,
  onChangePreviewWeapon,
  onlineOperatives,
  currentRoom,
  roomError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onUpdateRoomConfig,
  onStartRoomMatch,
  onInviteToRoom,
  myClientId,
  touchHudMode,
  onChangeTouchHudMode,
  sensitivity,
  onChangeSensitivity,
  onSignInGoogle,
  onSignOut,
}: LobbyModalProps) {
  const [nameInput, setNameInput] = useState(profile.username);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [newRoomMode, setNewRoomMode] = useState<Exclude<GameMode, 'TRAINING'>>('SQUAD');
  const [newRoomWeather, setNewRoomWeather] = useState<WeatherMode>('CLEAR');
  const [newRoomTime, setNewRoomTime] = useState<TimeOfDayMode>('CYCLE');
  const [includeDrones, setIncludeDrones] = useState(false);

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [incomingReqs, setIncomingReqs] = useState<IncomingFriendRequest[]>([]);
  const [discoverList, setDiscoverList] = useState<Array<{ uid: string; username: string; level: number; onlineStatus: string }>>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendMessage, setFriendMessage] = useState<string | null>(null);

  const [history, setHistory] = useState<StoredMatchRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [muted, setMuted] = useState(audioEngine.isMuted());
  const [musicVol, setMusicVol] = useState(0.35);
  const [sfxVol, setSfxVol] = useState(0.7);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setNameInput(profile.username);
  }, [profile.username]);

  useEffect(() => {
    if (activeTab === 'FRIENDS' && !profile.isGuest) {
      setFriendsLoading(true);
      Promise.all([fetchFriendsAndRequests(profile.uid), searchOperatives(profile.uid)])
        .then(([fr, ops]) => {
          setFriends(fr.friends);
          setIncomingReqs(fr.incoming);
          setDiscoverList(ops);
        })
        .catch((err) => setFriendMessage(err instanceof Error ? err.message : 'Unable to load friends'))
        .finally(() => setFriendsLoading(false));
    }
    if (activeTab === 'PROFILE') {
      setHistoryLoading(true);
      fetchMatchHistory(profile)
        .then(setHistory)
        .catch(() => setHistory([]))
        .finally(() => setHistoryLoading(false));
    }
  }, [activeTab, profile.uid, profile.isGuest]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const canClaimDaily = profile.lastDailyClaimDay !== todayStr;
  const nextDailyIndex = profile.dailyRewardStreak % DAILY_REWARDS.length;

  const handleEquip = async (slot: 'skin' | 'outfit' | 'hair' | 'accessory' | 'parachute', itemId: string) => {
    audioEngine.playUiClick();
    const avatar = { ...profile.avatar };
    if (slot === 'skin') avatar.skinId = itemId;
    if (slot === 'outfit') avatar.outfitId = itemId;
    if (slot === 'hair') avatar.hairId = itemId;
    if (slot === 'accessory') avatar.accessoryId = itemId;
    if (slot === 'parachute') avatar.parachuteId = itemId;
    await onUpdateProfile({ ...profile, avatar }, true, false, false);
  };

  const handleBuyItem = async (itemId: string, price: number) => {
    if (profile.unlockedItems.includes(itemId) || profile.credits < price) return;
    audioEngine.playLootPickup();
    const next: PlayerProfileData = {
      ...profile,
      credits: profile.credits - price,
      unlockedItems: [...profile.unlockedItems, itemId],
    };
    await onUpdateProfile(next, false, true, false);
  };

  const handleClaimDaily = async () => {
    if (!canClaimDaily) return;
    audioEngine.playLootPickup();
    const reward = DAILY_REWARDS[nextDailyIndex];
    const next: PlayerProfileData = {
      ...profile,
      credits: profile.credits + reward,
      dailyRewardStreak: profile.dailyRewardStreak + 1,
      lastDailyClaimDay: todayStr,
    };
    await onUpdateProfile(next, false, true, false);
  };

  const xpNeeded = xpForNextLevel(profile.level);
  const kdRatio =
    profile.matchesPlayed > 0
      ? (profile.eliminations / Math.max(1, profile.matchesPlayed - profile.wins)).toFixed(2)
      : '0.00';

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#05080E]/82 p-4 sm:p-6">
      <div className="w-full max-w-4xl max-h-[86vh] flex flex-col rounded-xl bg-[#0B1220] border border-slate-700/80 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#0F172A]">
          <div className="flex items-center gap-3">
            <h2
              className="text-xl font-bold tracking-wider text-slate-100 uppercase"
              style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              {activeTab === 'CUSTOMIZE' && 'Operative Customization'}
              {activeTab === 'INVENTORY' && 'Tactical Armory & Inventory'}
              {activeTab === 'STORE' && 'Shadow Armory Store'}
              {activeTab === 'FRIENDS' && 'Squad & Friends Network'}
              {activeTab === 'ROOM' && 'Custom Tactical Room'}
              {activeTab === 'DAILY' && 'Daily Supply Drops'}
              {activeTab === 'PROFILE' && 'Operative Dossier & History'}
              {activeTab === 'SETTINGS' && 'Graphics, Audio & Mobile HUD'}
            </h2>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-sm font-mono tabular-nums text-amber-400 font-semibold">
              <Coins className="w-4 h-4" />
              <span>{profile.credits}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                audioEngine.playUiClick();
                onClose();
              }}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'CUSTOMIZE' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-3">
                  <label className="block text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Operative Callsign
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg bg-[#070B12] border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        void onUpdateProfile(
                          { ...profile, username: sanitizeUsername(nameInput) },
                          true,
                          false,
                          false,
                        );
                      }}
                      className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
                    >
                      Save Name
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-3">
                  <label className="block text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Operative Silhouette & Lobby Weapon
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(['male', 'female'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          audioEngine.playUiClick();
                          void onUpdateProfile(
                            { ...profile, avatar: { ...profile.avatar, gender: g } },
                            true,
                            false,
                            false,
                          );
                        }}
                        className={`px-4 py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                          profile.avatar.gender === g
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-[#070B12] text-slate-300 border border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        {g} Operative
                      </button>
                    ))}
                    {(Object.keys(WEAPON_SPECS) as WeaponId[]).map((wId) => (
                      <button
                        key={wId}
                        type="button"
                        onClick={() => {
                          audioEngine.playUiClick();
                          onChangePreviewWeapon(wId);
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                          previewWeapon === wId
                            ? 'bg-sky-500 text-slate-950 font-semibold'
                            : 'bg-[#070B12] text-slate-300 border border-slate-700'
                        }`}
                      >
                        {WEAPON_SPECS[wId].category}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {(['skin', 'outfit', 'hair', 'accessory', 'parachute'] as const).map((slot) => {
                const items = COSMETIC_CATALOG.filter((c) => c.slot === slot);
                const equippedId =
                  slot === 'skin'
                    ? profile.avatar.skinId
                    : slot === 'outfit'
                      ? profile.avatar.outfitId
                      : slot === 'hair'
                        ? profile.avatar.hairId
                        : slot === 'accessory'
                          ? profile.avatar.accessoryId
                          : profile.avatar.parachuteId;
                return (
                  <div key={slot} className="space-y-2.5">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      {slot} Selection
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {items.map((item) => {
                        const unlocked = profile.unlockedItems.includes(item.id);
                        const equipped = equippedId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!unlocked}
                            onClick={() => void handleEquip(slot, item.id)}
                            className={`flex items-center justify-between p-3.5 rounded-lg border text-left transition-colors ${
                              equipped
                                ? 'bg-sky-500/15 border-sky-400 text-white'
                                : unlocked
                                  ? 'bg-[#0F172A] border-slate-800 text-slate-200 hover:border-slate-600'
                                  : 'bg-[#070B12] border-slate-800/60 text-slate-500 opacity-65 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <span
                                className="w-5 h-5 rounded border border-white/20 shrink-0"
                                style={{
                                  background: `linear-gradient(135deg, ${item.primaryColor}, ${item.secondaryColor})`,
                                }}
                              />
                              <div>
                                <div className="text-sm font-semibold">{item.name}</div>
                                <div className="text-xs text-slate-400">{item.rarity}</div>
                              </div>
                            </div>
                            {equipped ? (
                              <Check className="w-4 h-4 text-sky-400" />
                            ) : !unlocked ? (
                              <Lock className="w-4 h-4 text-slate-500" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'INVENTORY' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800">
                  <div className="text-xs text-slate-400">Unlocked Gear</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-white mt-1">
                    {profile.unlockedItems.length} / {COSMETIC_CATALOG.length}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800">
                  <div className="text-xs text-slate-400">Operative Level</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-amber-400 mt-1">
                    LV {profile.level}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800">
                  <div className="text-xs text-slate-400">Achievements</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-sky-400 mt-1">
                    {profile.achievements.length}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800">
                  <div className="text-xs text-slate-400">Battle Credits</div>
                  <div className="text-2xl font-mono tabular-nums font-bold text-amber-400 mt-1">
                    {profile.credits}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {COSMETIC_CATALOG.filter((i) => profile.unlockedItems.includes(i.id)).map((item) => {
                  const equipped =
                    profile.avatar.skinId === item.id ||
                    profile.avatar.outfitId === item.id ||
                    profile.avatar.hairId === item.id ||
                    profile.avatar.accessoryId === item.id ||
                    profile.avatar.parachuteId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-4 rounded-lg bg-[#0F172A] border border-slate-800"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="w-7 h-7 rounded border border-white/20"
                          style={{
                            background: `linear-gradient(135deg, ${item.primaryColor}, ${item.secondaryColor})`,
                          }}
                        />
                        <div>
                          <div className="text-sm font-semibold text-white">{item.name}</div>
                          <div className="text-xs text-slate-400">
                            {item.slot.toUpperCase()} · {item.rarity}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleEquip(item.slot, item.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          equipped
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        {equipped ? 'Equipped' : 'Equip'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'STORE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {COSMETIC_CATALOG.filter((c) => c.price > 0).map((item) => {
                const owned = profile.unlockedItems.includes(item.id);
                const canAfford = profile.credits >= item.price;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-11 h-11 rounded-lg border border-white/15 shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${item.primaryColor}, ${item.secondaryColor})`,
                          }}
                        />
                        <div>
                          <div className="text-sm font-bold text-white">{item.name}</div>
                          <div className="text-xs text-slate-400">
                            {item.slot.toUpperCase()} · {item.rarity}
                          </div>
                        </div>
                      </div>
                    </div>
                    {owned ? (
                      <button
                        type="button"
                        onClick={() => void handleEquip(item.slot, item.id)}
                        className="w-full py-2 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-300 text-xs font-semibold hover:bg-sky-500/25"
                      >
                        Owned · Equip Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => void handleBuyItem(item.id, item.price)}
                        className={`w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                          canAfford
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <Coins className="w-3.5 h-3.5" />
                        <span>Unlock for {item.price}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'FRIENDS' && (
            <div className="space-y-6">
              {profile.isGuest && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg bg-amber-500/10 border border-amber-500/40">
                  <div>
                    <div className="text-sm font-bold text-amber-300">Guest Session Active</div>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Sign in with Google to save persistent Firestore friends, send friend requests, and sync across devices.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignInGoogle}
                    className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs whitespace-nowrap"
                  >
                    Sign In with Google
                  </button>
                </div>
              )}

              {friendMessage && (
                <div className="p-3 rounded-lg bg-slate-800 text-xs text-amber-300">{friendMessage}</div>
              )}

              {/* Live WebSocket Online Operatives */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Connected Online Operatives ({onlineOperatives.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {onlineOperatives.map((op) => (
                    <div
                      key={op.clientId}
                      className="flex items-center justify-between p-3 rounded-lg bg-[#0F172A] border border-slate-800"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {op.username} {op.clientId === myClientId ? '(You)' : ''}
                        </div>
                        <div className="text-xs text-slate-400">
                          {op.status.replace('_', ' ')} {op.roomCode ? `· Room ${op.roomCode}` : ''}
                        </div>
                      </div>
                      {op.clientId !== myClientId && currentRoom && (
                        <button
                          type="button"
                          onClick={() => onInviteToRoom(op.uid)}
                          className="px-3 py-1.5 rounded bg-sky-500 text-slate-950 text-xs font-bold"
                        >
                          Invite
                        </button>
                      )}
                      {op.clientId !== myClientId && op.roomCode && !currentRoom && (
                        <button
                          type="button"
                          onClick={() => onJoinRoom(op.roomCode!)}
                          className="px-3 py-1.5 rounded bg-amber-500 text-slate-950 text-xs font-bold"
                        >
                          Join {op.roomCode}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {!profile.isGuest && (
                <>
                  {/* Incoming Friend Requests */}
                  {incomingReqs.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold tracking-wider text-amber-400 uppercase">
                        Incoming Requests ({incomingReqs.length})
                      </h3>
                      {incomingReqs.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between p-3 rounded-lg bg-[#0F172A] border border-amber-500/40"
                        >
                          <span className="text-sm font-semibold text-white">{req.fromUsername}</span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await respondFriendRequest(profile.uid, req, true);
                                const fr = await fetchFriendsAndRequests(profile.uid);
                                setFriends(fr.friends);
                                setIncomingReqs(fr.incoming);
                              }}
                              className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 text-xs font-bold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await respondFriendRequest(profile.uid, req, false);
                                const fr = await fetchFriendsAndRequests(profile.uid);
                                setIncomingReqs(fr.incoming);
                              }}
                              className="px-3 py-1.5 rounded bg-slate-800 text-slate-300 text-xs"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Friends Roster */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      Saved Friends ({friends.length})
                    </h3>
                    {friendsLoading ? (
                      <div className="text-xs text-slate-400">Loading friends network...</div>
                    ) : friends.length === 0 ? (
                      <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 text-xs text-slate-400">
                        No saved friends yet. Send a request to an operative below.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {friends.map((f) => (
                          <div
                            key={f.uid}
                            className="flex items-center justify-between p-3 rounded-lg bg-[#0F172A] border border-slate-800"
                          >
                            <div>
                              <div className="text-sm font-semibold text-white">{f.username}</div>
                              <div className="text-xs text-slate-400">
                                LV {f.level} · {f.wins} Wins · {f.onlineStatus}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              {currentRoom && (
                                <button
                                  type="button"
                                  onClick={() => onInviteToRoom(f.uid)}
                                  className="px-2.5 py-1.5 rounded bg-sky-500 text-slate-950 text-xs font-bold"
                                >
                                  Invite
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  await removeFriend(f.friendshipId);
                                  setFriends((prev) => prev.filter((x) => x.uid !== f.uid));
                                }}
                                className="px-2.5 py-1.5 rounded bg-slate-800 text-slate-400 hover:text-red-400 text-xs"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Discover Players */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      Discover Registered Operatives
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {discoverList
                        .filter((d) => !friends.some((f) => f.uid === d.uid))
                        .map((op) => (
                          <div
                            key={op.uid}
                            className="flex items-center justify-between p-3 rounded-lg bg-[#0F172A] border border-slate-800"
                          >
                            <div>
                              <div className="text-sm font-semibold text-white">{op.username}</div>
                              <div className="text-xs text-slate-400">LV {op.level}</div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await sendFriendRequest(profile, op.uid);
                                setFriendMessage(`Friend request sent to ${op.username}.`);
                              }}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-sky-500 hover:text-slate-950 text-xs font-semibold text-sky-300 transition-colors"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Add</span>
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {activeTab === 'ROOM' && (
            <div className="space-y-6">
              {roomError && (
                <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-300">
                  {roomError}
                </div>
              )}

              {!currentRoom ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="p-5 rounded-lg bg-[#0F172A] border border-slate-800 space-y-4">
                    <h3 className="text-sm font-bold text-white">Create Custom Room</h3>
                    <div className="space-y-2">
                      <label className="text-xs text-slate-400">Squad Mode</label>
                      <div className="flex gap-2">
                        {(['SOLO', 'DUO', 'SQUAD'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setNewRoomMode(m)}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold ${
                              newRoomMode === m
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-[#070B12] text-slate-300 border border-slate-700'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs text-slate-400">Weather</label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['CLEAR', 'OVERCAST', 'RAIN', 'DUSK'] as const).map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => setNewRoomWeather(w)}
                            className={`py-2 rounded-lg text-xs font-semibold ${
                              newRoomWeather === w
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-[#070B12] text-slate-300 border border-slate-700'
                            }`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs text-slate-400">Day / Night Lighting</label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['CYCLE', 'DAY', 'SUNSET', 'NIGHT'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setNewRoomTime(t)}
                            className={`py-2 rounded-lg text-xs font-semibold ${
                              newRoomTime === t
                                ? 'bg-sky-500 text-slate-950'
                                : 'bg-[#070B12] text-slate-300 border border-slate-700'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        onCreateRoom(newRoomMode, newRoomWeather, newRoomTime);
                      }}
                      className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider"
                    >
                      Create Room
                    </button>
                  </div>

                  <div className="p-5 rounded-lg bg-[#0F172A] border border-slate-800 space-y-4 flex flex-col justify-between">
                    <div className="space-y-3">
                      <h3 className="text-sm font-bold text-white">Join Room by Code</h3>
                      <p className="text-xs text-slate-400">
                        Enter a friend's Room Code (e.g. SHD-482A) to sync into their live lobby.
                      </p>
                      <input
                        type="text"
                        placeholder="SHD-XXXX"
                        value={roomCodeInput}
                        onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B12] border border-slate-700 font-mono text-sm text-white uppercase tracking-widest focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        onJoinRoom(roomCodeInput);
                      }}
                      className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs uppercase tracking-wider"
                    >
                      Join Room
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-[#0F172A] border border-sky-500/40">
                    <div>
                      <div className="text-xs text-slate-400">Room Code · {currentRoom.mode}</div>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-2xl font-mono font-bold text-amber-400 tracking-widest">
                          {currentRoom.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(currentRoom.code);
                            setCopiedCode(true);
                            setTimeout(() => setCopiedCode(false), 1800);
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 text-xs text-slate-200 hover:bg-slate-700"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
                    >
                      Leave Room
                    </button>
                  </div>

                  {/* Host Controls */}
                  {currentRoom.hostClientId === myClientId && (
                    <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {(['SOLO', 'DUO', 'SQUAD'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => onUpdateRoomConfig(m, currentRoom.weather, currentRoom.timeOfDay)}
                            className={`px-3 py-1.5 rounded text-xs font-bold ${
                              currentRoom.mode === m ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                        {(['CLEAR', 'OVERCAST', 'RAIN', 'DUSK'] as const).map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() =>
                              onUpdateRoomConfig(
                                currentRoom.mode === 'TRAINING' ? 'SOLO' : currentRoom.mode,
                                w,
                                currentRoom.timeOfDay,
                              )
                            }
                            className={`px-3 py-1.5 rounded text-xs font-semibold ${
                              currentRoom.weather === w ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                      {currentRoom.members.length === 1 && (
                        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeDrones}
                            onChange={(e) => setIncludeDrones(e.target.checked)}
                            className="rounded border-slate-600"
                          />
                          <span>Spawn Aegis Security Drones for Solo Drop</span>
                        </label>
                      )}
                    </div>
                  )}

                  {/* Connected Room Members */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                      Connected Players ({currentRoom.members.length} / {currentRoom.maxPlayers})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {currentRoom.members.map((m) => (
                        <div
                          key={m.clientId}
                          className="flex items-center justify-between p-3 rounded-lg bg-[#0F172A] border border-slate-800"
                        >
                          <div className="flex items-center gap-2.5">
                            <Users className="w-4 h-4 text-sky-400" />
                            <div>
                              <div className="text-sm font-semibold text-white">
                                {m.username} {m.isHost ? '· Host' : ''}
                              </div>
                              <div className="text-xs text-slate-400">Team {m.teamId}</div>
                            </div>
                          </div>
                          <span
                            className={`text-xs font-bold ${
                              m.ready ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {m.ready ? 'READY' : 'WAITING'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end gap-3">
                    {currentRoom.hostClientId !== myClientId ? (
                      <button
                        type="button"
                        onClick={() => {
                          const me = currentRoom.members.find((m) => m.clientId === myClientId);
                          onToggleReady(!me?.ready);
                        }}
                        className="px-6 py-2.5 rounded-lg bg-sky-500 text-slate-950 font-bold text-xs uppercase tracking-wider"
                      >
                        Toggle Ready
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartRoomMatch(includeDrones)}
                        className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider"
                      >
                        <Play className="w-4 h-4" />
                        <span>Launch Room Match</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'DAILY' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between p-4 rounded-lg bg-[#0F172A] border border-slate-800">
                <div>
                  <div className="text-sm font-bold text-white">
                    7-Day Supply Streak: Day {(profile.dailyRewardStreak % 7) + 1}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {canClaimDaily
                      ? 'Today’s Battle Credits crate is ready to claim.'
                      : 'Today’s reward has already been claimed. Return tomorrow.'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!canClaimDaily}
                  onClick={() => void handleClaimDaily()}
                  className={`px-5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 ${
                    canClaimDaily
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Gift className="w-4 h-4" />
                  <span>{canClaimDaily ? `Claim +${DAILY_REWARDS[nextDailyIndex]}` : 'Claimed Today'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-7 gap-3">
                {DAILY_REWARDS.map((amount, idx) => {
                  const completed = idx < (profile.dailyRewardStreak % 7);
                  const isCurrent = idx === nextDailyIndex && canClaimDaily;
                  return (
                    <div
                      key={idx}
                      className={`p-3.5 rounded-lg border text-center space-y-1.5 ${
                        isCurrent
                          ? 'bg-amber-500/15 border-amber-400'
                          : completed
                            ? 'bg-sky-500/10 border-sky-500/40'
                            : 'bg-[#0F172A] border-slate-800'
                      }`}
                    >
                      <div className="text-xs text-slate-400 font-semibold">Day {idx + 1}</div>
                      <div className="text-lg font-mono font-bold text-amber-400">+{amount}</div>
                      <div className="text-[11px] text-slate-400">
                        {completed ? 'Claimed' : isCurrent ? 'Available' : 'Locked'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'PROFILE' && (
            <div className="space-y-6">
              <div className="p-5 rounded-lg bg-[#0F172A] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-sky-400 font-semibold uppercase tracking-wider">
                    {profile.isGuest ? 'Guest Operative' : 'Verified Google Operative'}
                  </div>
                  <div className="text-2xl font-bold text-white mt-0.5">{profile.username}</div>
                  <div className="text-xs text-slate-400 font-mono mt-1">
                    LV {profile.level} · {profile.xp} / {xpNeeded} XP
                  </div>
                  <div className="w-56 h-2 rounded-full bg-slate-800 mt-2 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-amber-400 to-sky-400"
                      style={{ width: `${Math.min(100, (profile.xp / xpNeeded) * 100)}%` }}
                    />
                  </div>
                </div>
                <div>
                  {profile.isGuest ? (
                    <button
                      type="button"
                      onClick={onSignInGoogle}
                      className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs"
                    >
                      Link Google Account
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Matches', val: profile.matchesPlayed },
                  { label: 'Victories', val: profile.wins },
                  { label: 'Eliminations', val: profile.eliminations },
                  { label: 'Top 10', val: profile.top10s },
                  { label: 'K/D Ratio', val: kdRatio },
                ].map((stat) => (
                  <div key={stat.label} className="p-3.5 rounded-lg bg-[#0F172A] border border-slate-800">
                    <div className="text-xs text-slate-400">{stat.label}</div>
                    <div className="text-xl font-mono tabular-nums font-bold text-white mt-1">{stat.val}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Achievements
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Object.entries(ACHIEVEMENT_LABELS).map(([key, info]) => {
                    const earned = profile.achievements.includes(key);
                    return (
                      <div
                        key={key}
                        className={`flex items-center gap-3 p-3 rounded-lg border ${
                          earned
                            ? 'bg-amber-500/10 border-amber-500/40 text-white'
                            : 'bg-[#070B12] border-slate-800 text-slate-500'
                        }`}
                      >
                        <Award className={`w-5 h-5 shrink-0 ${earned ? 'text-amber-400' : 'text-slate-600'}`} />
                        <div>
                          <div className="text-xs font-bold">{info.title}</div>
                          <div className="text-[11px] opacity-80">{info.desc}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                  Recent Match History
                </h3>
                {historyLoading ? (
                  <div className="text-xs text-slate-400">Loading match records...</div>
                ) : history.length === 0 ? (
                  <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 text-xs text-slate-400">
                    No completed matches yet. Deploy to Shadow Island to record your stats.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {history.map((m) => (
                      <div
                        key={m.matchId}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[#0F172A] border border-slate-800 text-xs"
                      >
                        <div className="font-semibold text-white">
                          #{m.placement} / {m.totalPlayers} · {m.mode} · {m.weather}
                        </div>
                        <div className="font-mono tabular-nums text-slate-300">
                          {m.eliminations} Eliminations · {m.damageDealt} DMG · +{m.xpEarned} XP
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'SETTINGS' && (
            <div className="space-y-6">
              {/* Graphics Preset */}
              <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Monitor className="w-4 h-4 text-sky-400" />
                    <span>3D Graphics Quality (Android 6GB RAM Optimized)</span>
                  </div>
                  <span className="text-xs font-mono text-amber-400">{profile.graphicsPreset}</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as GraphicsPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        void onUpdateProfile({ ...profile, graphicsPreset: preset }, false, false, true);
                      }}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        profile.graphicsPreset === preset
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-[#070B12] text-slate-300 border border-slate-700'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-400">
                  LOW / MEDIUM disables expensive shadow passes and caps foliage density & pixel ratio for smooth 60fps on 6GB RAM Android devices.
                </p>
              </div>

              {/* Audio Settings */}
              <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
                    <span>Procedural Audio Engine</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !muted;
                      setMuted(next);
                      audioEngine.setMuted(next);
                    }}
                    className="px-3 py-1.5 rounded bg-slate-800 text-xs font-semibold text-white"
                  >
                    {muted ? 'Unmute All' : 'Mute All'}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="space-y-1.5 text-xs text-slate-300">
                    <span>Music Volume ({Math.round(musicVol * 100)}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={musicVol}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setMusicVol(v);
                        audioEngine.setVolumes(v, sfxVol);
                      }}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-1.5 text-xs text-slate-300">
                    <span>SFX & Ambience ({Math.round(sfxVol * 100)}%)</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sfxVol}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setSfxVol(v);
                        audioEngine.setVolumes(musicVol, v);
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>

              {/* Mobile Touch HUD & Sensitivity */}
              <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Smartphone className="w-4 h-4 text-amber-400" />
                  <span>Touchscreen Controls & Camera Sensitivity</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="text-xs text-slate-400">Mobile Virtual HUD Visibility</div>
                    <div className="flex gap-2">
                      {(['AUTO', 'ON', 'OFF'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeTouchHudMode(m)}
                          className={`flex-1 py-2 rounded-lg text-xs font-bold ${
                            touchHudMode === m
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-[#070B12] text-slate-300 border border-slate-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="space-y-1.5 text-xs text-slate-300">
                    <span>HUD Button Scale ({profile.hudScale.toFixed(2)}x)</span>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={profile.hudScale}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        void onUpdateProfile({ ...profile, hudScale: val }, false, false, true);
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
                <label className="block space-y-1.5 text-xs text-slate-300">
                  <span>Camera Look Sensitivity ({sensitivity.toFixed(1)}x)</span>
                  <input
                    type="range"
                    min={0.4}
                    max={2.4}
                    step={0.1}
                    value={sensitivity}
                    onChange={(e) => onChangeSensitivity(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>

              {/* Firebase & Android Build Status */}
              <div className="p-4 rounded-lg bg-[#0F172A] border border-slate-800 space-y-2 text-xs text-slate-300">
                <div className="flex items-center gap-2 font-bold text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Backend, Firebase & Android Build Info</span>
                </div>
                <p>
                  Firebase Project: <span className="font-mono text-sky-300">{FIREBASE_APP_INFO.projectId}</span> · Database:{' '}
                  <span className="font-mono text-sky-300">{FIREBASE_APP_INFO.databaseId}</span>
                </p>
                <p className="text-slate-400">
                  Android Gradle/Capacitor wrapper files are included in <span className="font-mono text-slate-200">/android/</span> with deployment instructions in <span className="font-mono text-slate-200">DEPLOYMENT_AND_ANDROID_BUILD.md</span>.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
