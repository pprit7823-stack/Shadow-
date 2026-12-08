import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Backpack,
  Coins,
  Crosshair,
  Gift,
  LogIn,
  Map as MapIcon,
  Pause,
  Play,
  Settings as SettingsIcon,
  Shield,
  ShoppingBag,
  Sliders,
  Trophy,
  User,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  type GameMode,
  type LootItemState,
  type MatchResultSummary,
  type NetPlayerState,
  type OnlineOperativePresence,
  type PlaneState,
  type RoomInfo,
  type SafeZoneState,
  type TimeOfDayMode,
  type WeaponId,
  type WeatherMode,
  WEAPON_SPECS,
} from './shared/gameTypes.ts';
import {
  auth,
  signInWithGoogle,
  signOutFirebase,
  testFirestoreConnection,
} from './services/firebaseClient.ts';
import {
  type PlayerProfileData,
  createGuestProfile,
  loadOrCreateFirebaseProfile,
  recordCompletedMatch,
  sanitizeUsername,
  updatePrivateEconomy,
  updatePrivateSettings,
  updatePublicIdentity,
} from './services/profileService.ts';
import { audioEngine } from './game/audioEngine.ts';
import { LobbyStage3D } from './components/LobbyStage3D.tsx';
import { CinematicIntro } from './components/CinematicIntro.tsx';
import {
  BattleRoyaleViewport,
  type MatchHudSnapshot,
  type VirtualControlState,
} from './components/BattleRoyaleViewport.tsx';
import { TacticalMapCanvas } from './components/TacticalMapCanvas.tsx';
import { MobileTouchHud } from './components/MobileTouchHud.tsx';
import { LobbyModal, type LobbyTabId } from './components/LobbyModals.tsx';

class GameErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SHADOW STRIKE ErrorBoundary:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-[#070B12] text-slate-100 p-6 text-center space-y-4">
          <h1 className="text-2xl font-bold text-amber-400">SHADOW STRIKE Recovery</h1>
          <p className="text-sm text-slate-300 max-w-md">{this.state.error}</p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="px-5 py-2.5 rounded-lg bg-sky-500 text-slate-950 font-bold text-xs uppercase"
          >
            Return to Lobby
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type AppScreen = 'INTRO' | 'AUTH' | 'LOBBY' | 'MATCH' | 'RESULTS';

interface ActiveMatchBoot {
  matchId: string;
  yourId: string;
  mode: GameMode;
  weather: WeatherMode;
  timeOfDay: TimeOfDayMode;
  plane: PlaneState;
  safeZone: SafeZoneState;
  players: NetPlayerState[];
  loot: LootItemState[];
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('INTRO');
  const [profile, setProfile] = useState<PlayerProfileData | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [guestNameInput, setGuestNameInput] = useState('');

  const [selectedMode, setSelectedMode] = useState<Exclude<GameMode, 'TRAINING'>>('SOLO');
  const [previewWeapon, setPreviewWeapon] = useState<WeaponId>('VX_ASSAULT');
  const [activeModal, setActiveModal] = useState<LobbyTabId | null>(null);
  const [muted, setMuted] = useState(false);
  const [sensitivity, setSensitivity] = useState(1.0);
  const [touchHudMode, setTouchHudMode] = useState<'AUTO' | 'ON' | 'OFF'>('AUTO');
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  // WebSocket Multiplayer State
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [myClientId, setMyClientId] = useState<string | null>(null);
  const [onlineOperatives, setOnlineOperatives] = useState<OnlineOperativePresence[]>([]);
  const [queueStatus, setQueueStatus] = useState<{
    mode: string;
    count: number;
    countdown: number | null;
    players: string[];
  } | null>(null);
  const [currentRoom, setCurrentRoom] = useState<RoomInfo | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<{ fromUsername: string; roomCode: string; mode: string } | null>(
    null,
  );

  // Active Match State
  const [matchBoot, setMatchBoot] = useState<ActiveMatchBoot | null>(null);
  const [hud, setHud] = useState<MatchHudSnapshot | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResultSummary | null>(null);
  const [paused, setPaused] = useState(false);
  const [showFullMap, setShowFullMap] = useState(false);
  const [showInventory, setShowInventory] = useState(false);
  const [hudEditMode, setHudEditMode] = useState(false);

  const virtualControlsRef = useRef<VirtualControlState>({
    moveX: 0,
    moveY: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    sprinting: false,
    crouching: false,
    aiming: false,
    firing: false,
    jumpPressed: false,
    interactPressed: false,
    reloadPressed: false,
  });

  const viewportEventRef = useRef<((type: string, payload: Record<string, unknown>) => void) | null>(null);
  const profileRef = useRef<PlayerProfileData | null>(null);
  profileRef.current = profile;

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);
    void testFirestoreConnection();

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const loaded = await loadOrCreateFirebaseProfile(user);
          setProfile(loaded);
          setScreen((prev) => (prev === 'INTRO' ? 'INTRO' : 'LOBBY'));
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Failed to load profile.');
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Connect WebSocket with Auto-Reconnect
  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer = 0;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const prof = profileRef.current;
        if (prof) {
          ws.send(
            JSON.stringify({
              type: 'auth:identify',
              payload: { uid: prof.uid, username: prof.username, avatar: prof.avatar },
            }),
          );
        }
      };

      ws.onmessage = (event) => {
        let msg: { type?: string; payload?: Record<string, unknown> };
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const type = msg.type || '';
        const p = msg.payload || {};

        if (type === 'session:welcome') {
          setMyClientId(String(p.clientId || ''));
        } else if (type === 'presence:list') {
          setOnlineOperatives((p.operatives as OnlineOperativePresence[]) || []);
        } else if (type === 'matchmaking:status') {
          const count = Number(p.count || 0);
          setQueueStatus(
            count > 0
              ? {
                  mode: String(p.mode || 'SOLO'),
                  count,
                  countdown: p.countdown === null ? null : Number(p.countdown),
                  players: (p.players as string[]) || [],
                }
              : null,
          );
        } else if (type === 'room:state') {
          setRoomError(null);
          setCurrentRoom(p as unknown as RoomInfo);
        } else if (type === 'room:left') {
          setCurrentRoom(null);
        } else if (type === 'room:error') {
          setRoomError(String(p.message || 'Room error'));
        } else if (type === 'room:invited') {
          setPendingInvite({
            fromUsername: String(p.fromUsername || 'Operative'),
            roomCode: String(p.roomCode || ''),
            mode: String(p.mode || 'SQUAD'),
          });
        } else if (type === 'match:started') {
          audioEngine.stopLobbyMusic();
          setQueueStatus(null);
          setCurrentRoom(null);
          setActiveModal(null);
          setPaused(false);
          setShowFullMap(false);
          setShowInventory(false);
          setMatchBoot(p as unknown as ActiveMatchBoot);
          setScreen('MATCH');
        } else if (type === 'match:ended') {
          const summary = p as unknown as MatchResultSummary;
          if (summary.placement === 1) {
            audioEngine.playVictoryFanfare();
          }
          setMatchResult(summary);
          setMatchBoot(null);
          setHud(null);
          setScreen('RESULTS');
          const curProf = profileRef.current;
          if (curProf) {
            void recordCompletedMatch(curProf, summary).then((updated) => {
              setProfile(updated);
            });
          }
        } else {
          viewportEventRef.current?.(type, p);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closedByUnmount = true;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const sendWs = useCallback((type: string, payload: Record<string, unknown> = {}) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }, []);

  // Identify profile to WebSocket whenever profile changes
  useEffect(() => {
    if (profile && wsConnected) {
      sendWs('auth:identify', {
        uid: profile.uid,
        username: profile.username,
        avatar: profile.avatar,
      });
    }
  }, [profile?.uid, profile?.username, profile?.avatar, wsConnected, sendWs]);

  // Lobby music lifecycle
  useEffect(() => {
    if (screen === 'LOBBY') {
      audioEngine.startLobbyMusic();
    } else {
      audioEngine.stopLobbyMusic();
    }
  }, [screen]);

  // Match keyboard toggles (Map M, Inventory Tab, Pause Esc)
  useEffect(() => {
    if (screen !== 'MATCH') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        setShowFullMap((prev) => !prev);
      } else if (e.code === 'Tab') {
        e.preventDefault();
        setShowInventory((prev) => !prev);
      } else if (e.code === 'Escape') {
        if (showFullMap) setShowFullMap(false);
        else if (showInventory) setShowInventory(false);
        else setPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, showFullMap, showInventory]);

  const handleIntroComplete = useCallback(() => {
    audioEngine.unlock();
    setScreen(profileRef.current ? 'LOBBY' : 'AUTH');
  }, []);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    audioEngine.playUiClick();
    try {
      const user = await signInWithGoogle();
      const loaded = await loadOrCreateFirebaseProfile(user);
      setProfile(loaded);
      setScreen('LOBBY');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleGuestLogin = () => {
    setAuthError(null);
    audioEngine.playUiClick();
    const guest = createGuestProfile(guestNameInput);
    setProfile(guest);
    setScreen('LOBBY');
  };

  const handleUpdateProfile = async (
    next: PlayerProfileData,
    syncPublic = false,
    syncEconomy = false,
    syncSettings = false,
  ) => {
    setProfile(next);
    if (syncPublic) await updatePublicIdentity(next);
    if (syncEconomy) await updatePrivateEconomy(next);
    if (syncSettings) await updatePrivateSettings(next);
  };

  const showTouchHud = touchHudMode === 'ON' || (touchHudMode === 'AUTO' && isTouchDevice);

  return (
    <GameErrorBoundary>
      <div className="w-full h-full flex items-center justify-center bg-[#04070C] overflow-hidden">
        <div className="relative w-[min(100vw,calc(100vh*16/9))] h-[min(100vh,calc(100vw*9/16))] bg-[#070B12] text-slate-100 overflow-hidden shadow-2xl">
        {/* 3D Lobby & Intro Stage */}
        {(screen === 'INTRO' || screen === 'AUTH' || screen === 'LOBBY' || screen === 'RESULTS') && profile?.avatar && (
          <LobbyStage3D
            mode={screen === 'INTRO' ? 'INTRO' : 'LOBBY'}
            avatar={profile.avatar}
            previewWeapon={previewWeapon}
            graphicsPreset={profile.graphicsPreset}
          />
        )}
        {(screen === 'INTRO' || screen === 'AUTH') && !profile && (
          <LobbyStage3D
            mode="INTRO"
            avatar={{
              gender: 'male',
              skinId: 'skin_obsidian',
              outfitId: 'outfit_recon',
              hairId: 'hair_tactical_fade',
              accessoryId: 'acc_none',
              parachuteId: 'chute_shadow',
            }}
            previewWeapon="VX_ASSAULT"
            graphicsPreset="HIGH"
          />
        )}

        {/* 1. CINEMATIC INTRO */}
        {screen === 'INTRO' && <CinematicIntro onComplete={handleIntroComplete} />}

        {/* 2. AUTHENTICATION SCREEN (Google + Guest) */}
        {screen === 'AUTH' && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#070B12]/78 p-4">
            <div className="w-full max-w-md rounded-xl bg-[#0B1220] border border-slate-700/80 p-7 space-y-6 shadow-2xl">
              <div className="text-center space-y-1.5">
                <p className="text-xs tracking-[0.28em] text-amber-400 font-semibold uppercase">
                  Created By Pritam Dolui
                </p>
                <h1
                  className="text-4xl font-extrabold tracking-[0.12em] text-white"
                  style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
                >
                  SHADOW STRIKE
                </h1>
                <p className="text-xs tracking-[0.22em] text-sky-400">
                  ENTER THE SHADOW. RULE THE BATTLE.
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-300">
                  {authError}
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={!authReady}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2.5 transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Continue with Google (Cloud Profile)</span>
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-800" />
                  <span className="px-3 text-xs text-slate-500">OR</span>
                  <div className="flex-grow border-t border-slate-800" />
                </div>

                <input
                  type="text"
                  maxLength={24}
                  placeholder="Guest Callsign (optional)"
                  value={guestNameInput}
                  onChange={(e) => setGuestNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B12] border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={handleGuestLogin}
                  className="w-full py-3 px-4 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-sky-500/40 text-sky-300 font-semibold text-sm transition-colors"
                >
                  Play as Guest Operative
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3. MAIN 3D MULTIPLAYER LOBBY */}
        {screen === 'LOBBY' && profile && (
          <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
            {/* Top Perimeter Bar */}
            <header className="pointer-events-auto flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playUiClick();
                    setActiveModal('PROFILE');
                  }}
                  className="flex items-center gap-3 px-4 py-2 rounded-lg bg-[#0B1220]/92 border border-slate-700/80 hover:border-sky-400/60 transition-colors"
                >
                  <User className="w-5 h-5 text-sky-400" />
                  <div className="text-left">
                    <div className="text-sm font-bold text-white leading-tight">{profile.username}</div>
                    <div className="text-[11px] font-mono tabular-nums text-amber-400">
                      LV {profile.level} · {profile.wins} Wins
                    </div>
                  </div>
                </button>

                <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1220]/92 border border-slate-800 text-sm font-mono tabular-nums text-amber-400 font-semibold">
                  <Coins className="w-4 h-4" />
                  <span>{profile.credits}</span>
                </div>
              </div>

              <div className="hidden md:block text-center">
                <div
                  className="text-2xl font-extrabold tracking-[0.16em] text-white"
                  style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
                >
                  SHADOW STRIKE
                </div>
                <div className="text-[10px] tracking-[0.24em] text-slate-400 uppercase">
                  Created By Pritam Dolui
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="px-3.5 py-2 rounded-lg bg-[#0B1220]/92 border border-slate-800 text-xs font-mono tabular-nums text-slate-300">
                  {wsConnected ? `${onlineOperatives.length} Online` : 'Connecting...'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    audioEngine.setMuted(next);
                  }}
                  className="p-2.5 rounded-lg bg-[#0B1220]/92 border border-slate-800 text-slate-200 hover:border-slate-600"
                  aria-label="Toggle Mute"
                >
                  {muted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playUiClick();
                    setActiveModal('SETTINGS');
                  }}
                  className="p-2.5 rounded-lg bg-[#0B1220]/92 border border-slate-800 text-slate-200 hover:border-slate-600"
                  aria-label="Settings"
                >
                  <SettingsIcon className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Incoming Room Invite Toast */}
            {pendingInvite && (
              <div className="pointer-events-auto self-end mt-3 p-4 rounded-lg bg-[#0B1220] border border-amber-400 shadow-xl max-w-xs space-y-2">
                <div className="text-xs font-bold text-amber-400">Squad Invite Received</div>
                <p className="text-xs text-slate-200">
                  {pendingInvite.fromUsername} invited you to {pendingInvite.mode} Room{' '}
                  <span className="font-mono font-bold text-white">{pendingInvite.roomCode}</span>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      sendWs('room:join', { code: pendingInvite.roomCode });
                      setPendingInvite(null);
                      setActiveModal('ROOM');
                    }}
                    className="flex-1 py-1.5 rounded bg-amber-500 text-slate-950 font-bold text-xs"
                  >
                    Join Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingInvite(null)}
                    className="px-3 py-1.5 rounded bg-slate-800 text-slate-300 text-xs"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {/* Live Matchmaking Queue Banner */}
            {queueStatus && (
              <div className="pointer-events-auto self-center mb-2 px-5 py-3 rounded-lg bg-[#0B1220]/95 border border-sky-400/70 flex flex-wrap items-center gap-4 shadow-xl">
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-sky-300 uppercase tracking-wider">
                    Online {queueStatus.mode} Matchmaking · {queueStatus.count} Real Player{queueStatus.count === 1 ? '' : 's'} Queued
                  </div>
                  <div className="text-slate-400">
                    {queueStatus.countdown !== null
                      ? `Deploying to Shadow Island in ${Math.ceil(queueStatus.countdown)}s...`
                      : 'Waiting for at least 2 real online players (or launch Training Drop / Custom Room).'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => sendWs('matchmaking:leave')}
                  className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Bottom Dock (Unobstructed 3D Operative Centerpiece) */}
            <div className="pointer-events-auto mx-auto w-full max-w-4xl flex flex-col gap-2.5">
              {/* Primary Deploy Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0B1220]/92 border border-slate-700/80">
                <div className="flex items-center gap-1.5 bg-[#070B12] p-1 rounded-lg border border-slate-800">
                  {(['SOLO', 'DUO', 'SQUAD'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        setSelectedMode(m);
                      }}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap ${
                        selectedMode === m
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.playUiClick();
                      sendWs('match:start_training', { weather: 'CLEAR', timeOfDay: 'CYCLE' });
                    }}
                    className="px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-sky-500/50 text-sky-300 text-xs font-bold uppercase tracking-wider whitespace-nowrap"
                  >
                    Solo Drop (vs Aegis Drones)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.playUiClick();
                      if (queueStatus) sendWs('matchmaking:leave');
                      else sendWs('matchmaking:join', { mode: selectedMode });
                    }}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm uppercase tracking-wider whitespace-nowrap transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{queueStatus ? 'Leave Queue' : `Play ${selectedMode}`}</span>
                  </button>
                </div>
              </div>

              {/* Navigation Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto px-2 py-2 rounded-xl bg-[#0B1220]/92 border border-slate-800">
                {[
                  { id: 'CUSTOMIZE' as LobbyTabId, label: 'Character', icon: UserCheck },
                  { id: 'INVENTORY' as LobbyTabId, label: 'Inventory', icon: Backpack },
                  { id: 'STORE' as LobbyTabId, label: 'Store', icon: ShoppingBag },
                  { id: 'FRIENDS' as LobbyTabId, label: 'Friends', icon: Users },
                  { id: 'ROOM' as LobbyTabId, label: currentRoom ? `Room (${currentRoom.code})` : 'Custom Room', icon: Shield },
                  { id: 'DAILY' as LobbyTabId, label: 'Daily Rewards', icon: Gift },
                  { id: 'PROFILE' as LobbyTabId, label: 'Profile', icon: Trophy },
                  { id: 'SETTINGS' as LobbyTabId, label: 'Settings', icon: Sliders },
                ].map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        audioEngine.playUiClick();
                        setActiveModal(tab.id);
                      }}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Icon className="w-4 h-4 text-sky-400" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeModal && (
              <LobbyModal
                activeTab={activeModal}
                onClose={() => setActiveModal(null)}
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                previewWeapon={previewWeapon}
                onChangePreviewWeapon={setPreviewWeapon}
                onlineOperatives={onlineOperatives}
                currentRoom={currentRoom}
                roomError={roomError}
                onCreateRoom={(mode, weather, timeOfDay) => sendWs('room:create', { mode, weather, timeOfDay })}
                onJoinRoom={(code) => sendWs('room:join', { code })}
                onLeaveRoom={() => sendWs('room:leave')}
                onToggleReady={(ready) => sendWs('room:ready', { ready })}
                onUpdateRoomConfig={(mode, weather, timeOfDay) =>
                  sendWs('room:config', { mode, weather, timeOfDay })
                }
                onStartRoomMatch={(includeDrones) => sendWs('room:start', { includeDrones })}
                onInviteToRoom={(targetUid) => sendWs('room:invite', { targetUid })}
                myClientId={myClientId}
                touchHudMode={touchHudMode}
                onChangeTouchHudMode={setTouchHudMode}
                sensitivity={sensitivity}
                onChangeSensitivity={setSensitivity}
                onSignInGoogle={() => void handleGoogleLogin()}
                onSignOut={() => {
                  void signOutFirebase();
                  setProfile(null);
                  setActiveModal(null);
                  setScreen('AUTH');
                }}
              />
            )}
          </div>
        )}

        {/* 4. PLAYABLE 3D BATTLE ROYALE MATCH */}
        {screen === 'MATCH' && matchBoot && profile && (
          <>
            <BattleRoyaleViewport
              yourId={matchBoot.yourId}
              initialPlayers={matchBoot.players}
              initialLoot={matchBoot.loot}
              initialPlane={matchBoot.plane}
              initialSafeZone={matchBoot.safeZone}
              weather={matchBoot.weather}
              timeOfDay={matchBoot.timeOfDay}
              graphicsPreset={profile.graphicsPreset}
              sensitivity={sensitivity}
              virtualControlsRef={virtualControlsRef}
              onHudUpdate={setHud}
              sendWs={sendWs}
              wsEmitterRef={viewportEventRef}
              paused={paused || showFullMap || showInventory || hudEditMode}
            />

            {/* Low-Occlusion Combat HUD */}
            {hud && (
              <div className="absolute inset-0 z-10 pointer-events-none select-none p-3 sm:p-5 flex flex-col justify-between">
                {/* Top Row: Minimap | Match Stats | Kill Feed & Menu */}
                <div className="flex items-start justify-between gap-3">
                  <div className="pointer-events-auto flex flex-col items-start gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowFullMap((p) => !p)}
                      aria-label="Open Full Map"
                    >
                      <TacticalMapCanvas
                        mode="MINIMAP"
                        playerX={hud.playerX}
                        playerZ={hud.playerZ}
                        playerYaw={hud.playerYaw}
                        safeZone={hud.safeZone}
                        players={hud.playersForMap}
                        yourId={matchBoot.yourId}
                      />
                    </button>
                    {hud.outsideZone && (
                      <div className="px-2.5 py-1 rounded bg-red-600/90 text-white text-[11px] font-bold uppercase tracking-wider">
                        Outside Safe Zone · Taking Storm Damage
                      </div>
                    )}
                  </div>

                  {/* Center Match Status */}
                  <div className="flex items-center gap-4 px-4 py-2 rounded-lg bg-[#070B12]/82 border border-slate-700/80 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-400">ALIVE </span>
                      <span className="text-amber-400 font-bold text-sm">{hud.aliveCount}</span>
                      <span className="text-slate-500">/{hud.totalCount}</span>
                    </div>
                    <div>
                      <span className="text-slate-400">ELIMS </span>
                      <span className="text-sky-400 font-bold text-sm">{hud.eliminations}</span>
                    </div>
                    <div className="text-slate-200 font-bold">{formatClock(hud.elapsedSeconds)}</div>
                  </div>

                  {/* Top-Right Controls + Kill Feed */}
                  <div className="flex flex-col items-end gap-2">
                    <div className="pointer-events-auto flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowFullMap((p) => !p)}
                        className="p-2 rounded-lg bg-[#070B12]/82 border border-slate-700 text-slate-200 hover:text-white"
                        aria-label="Map"
                      >
                        <MapIcon className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowInventory((p) => !p)}
                        className="p-2 rounded-lg bg-[#070B12]/82 border border-slate-700 text-slate-200 hover:text-white"
                        aria-label="Backpack"
                      >
                        <Backpack className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaused((p) => !p)}
                        className="p-2 rounded-lg bg-[#070B12]/82 border border-slate-700 text-slate-200 hover:text-white"
                        aria-label="Pause"
                      >
                        <Pause className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="space-y-1 text-right">
                      {hud.killFeed.map((kf) => (
                        <div
                          key={kf.id}
                          className="px-2.5 py-1 rounded bg-[#070B12]/78 text-[11px] text-slate-200"
                        >
                          {kf.text}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Center Reticle & Hitmarker */}
                {hud.posture !== 'AIRCRAFT' && (
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
                    <Crosshair
                      className={`w-6 h-6 transition-transform ${
                        hud.hitmarkerActive ? 'text-amber-400 scale-125' : 'text-white/80'
                      }`}
                    />
                  </div>
                )}

                {/* Desktop Prompt Banner */}
                {!showTouchHud && (
                  <div className="self-center flex flex-col items-center gap-2">
                    {hud.posture === 'AIRCRAFT' && (
                      <div className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider">
                        Press F or Space to Drop from Transport Aircraft
                      </div>
                    )}
                    {hud.posture === 'SKYDIVE' && (
                      <div className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 font-bold text-xs uppercase tracking-wider">
                        Press Space to Deploy Parachute
                      </div>
                    )}
                    {hud.nearbyLoot && (
                      <div className="px-4 py-2 rounded-lg bg-[#070B12]/90 border border-amber-400 text-amber-300 text-xs font-bold">
                        Press E to pick up{' '}
                        {hud.nearbyLoot.weaponId
                          ? WEAPON_SPECS[hud.nearbyLoot.weaponId].name
                          : hud.nearbyLoot.type.replace('_', ' ')}
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom Status Bar (Health, Shield, Weapon) */}
                <div className="self-center w-full max-w-md flex flex-col gap-2">
                  <div className="flex items-center justify-center gap-2">
                    {hud.weapons.map((slot, idx) => {
                      const active = hud.activeWeapon === slot.weaponId;
                      return (
                        <button
                          key={slot.weaponId}
                          type="button"
                          onClick={() => sendWs('weapon:switch', { weaponId: slot.weaponId })}
                          className={`pointer-events-auto px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums ${
                            active
                              ? 'bg-[#0F172A]/95 border-amber-400 text-white'
                              : 'bg-[#070B12]/80 border-slate-700 text-slate-400'
                          }`}
                        >
                          <span className="text-sky-400 mr-1.5">[{idx + 1}]</span>
                          <span className="font-sans font-semibold mr-2">
                            {WEAPON_SPECS[slot.weaponId].category}
                          </span>
                          <span className="text-amber-300 font-bold">
                            {hud.reloading && active ? 'RLD' : `${slot.ammoInMag}/${slot.reserveAmmo}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="px-4 py-2.5 rounded-xl bg-[#070B12]/86 border border-slate-700/80 space-y-1.5">
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-mono tabular-nums text-sky-400 w-10">
                        SH {hud.shield}
                      </span>
                      <div className="flex-1 h-2 rounded bg-slate-800 overflow-hidden">
                        <div className="h-full bg-sky-400" style={{ width: `${hud.shield}%` }} />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] font-mono tabular-nums text-emerald-400 w-10">
                        HP {hud.health}
                      </span>
                      <div className="flex-1 h-2.5 rounded bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full ${hud.health < 30 ? 'bg-red-500' : 'bg-emerald-400'}`}
                          style={{ width: `${hud.health}%` }}
                        />
                      </div>
                    </div>
                    {!showTouchHud && (
                      <div className="text-[10px] text-slate-400 text-center pt-0.5">
                        Click view to lock aim · WASD Move · Shift Sprint · C Crouch · E Loot · R Reload · H Heal · G Shield · M Map · Esc Pause
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Mobile Touchscreen Controls */}
            {showTouchHud && hud && (
              <MobileTouchHud
                virtualControlsRef={virtualControlsRef}
                hudScale={profile.hudScale}
                editMode={hudEditMode}
                onExitEditMode={() => setHudEditMode(false)}
                hasNearbyLoot={Boolean(hud.nearbyLoot)}
                inAircraft={hud.posture === 'AIRCRAFT'}
                onToggleInventory={() => setShowInventory((p) => !p)}
                onToggleMap={() => setShowFullMap((p) => !p)}
                onUseMedkit={() => sendWs('item:use', { kind: 'MEDKIT' })}
                onUseShield={() => sendWs('item:use', { kind: 'SHIELD_CELL' })}
                medkits={hud.medkits}
                shieldCells={hud.shieldCells}
              />
            )}

            {/* Full Map Overlay (M) */}
            {showFullMap && hud && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#05080E]/86 p-4">
                <div className="rounded-xl bg-[#0B1220] border border-slate-700 p-5 space-y-3 max-w-xl w-full">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                      Shadow Island Tactical Map · Phase {hud.safeZone.phase}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowFullMap(false)}
                      className="px-3 py-1 rounded bg-slate-800 text-xs text-slate-200"
                    >
                      Close (M)
                    </button>
                  </div>
                  <div className="flex justify-center">
                    <TacticalMapCanvas
                      mode="FULLMAP"
                      playerX={hud.playerX}
                      playerZ={hud.playerZ}
                      playerYaw={hud.playerYaw}
                      safeZone={hud.safeZone}
                      players={hud.playersForMap}
                      yourId={matchBoot.yourId}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Backpack / Inventory Overlay (Tab) */}
            {showInventory && hud && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#05080E]/82 p-4">
                <div className="rounded-xl bg-[#0B1220] border border-slate-700 p-5 space-y-4 max-w-md w-full">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                      Field Backpack
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowInventory(false)}
                      className="px-3 py-1 rounded bg-slate-800 text-xs text-slate-200"
                    >
                      Close
                    </button>
                  </div>
                  <div className="space-y-2">
                    <div className="text-xs text-slate-400">Equipped Weapons</div>
                    {hud.weapons.length === 0 ? (
                      <div className="text-xs text-slate-500">No weapons collected yet.</div>
                    ) : (
                      hud.weapons.map((w) => (
                        <button
                          key={w.weaponId}
                          type="button"
                          onClick={() => sendWs('weapon:switch', { weaponId: w.weaponId })}
                          className={`w-full flex items-center justify-between p-3 rounded-lg border text-xs ${
                            hud.activeWeapon === w.weaponId
                              ? 'bg-sky-500/15 border-sky-400 text-white'
                              : 'bg-[#0F172A] border-slate-800 text-slate-300'
                          }`}
                        >
                          <span className="font-bold">{WEAPON_SPECS[w.weaponId].name}</span>
                          <span className="font-mono">
                            {w.ammoInMag} / {w.reserveAmmo}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={hud.medkits === 0}
                      onClick={() => sendWs('item:use', { kind: 'MEDKIT' })}
                      className="p-3 rounded-lg bg-[#0F172A] border border-emerald-500/40 text-xs text-emerald-300 font-bold disabled:opacity-40"
                    >
                      Use Medkit ({hud.medkits})
                    </button>
                    <button
                      type="button"
                      disabled={hud.shieldCells === 0}
                      onClick={() => sendWs('item:use', { kind: 'SHIELD_CELL' })}
                      className="p-3 rounded-lg bg-[#0F172A] border border-sky-500/40 text-xs text-sky-300 font-bold disabled:opacity-40"
                    >
                      Use Shield Cell ({hud.shieldCells})
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Pause Modal (Esc) */}
            {paused && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#05080E]/86 p-4">
                <div className="rounded-xl bg-[#0B1220] border border-slate-700 p-6 space-y-4 max-w-sm w-full text-center">
                  <h3
                    className="text-2xl font-extrabold tracking-wider text-white uppercase"
                    style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
                  >
                    Match Paused
                  </h3>
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setPaused(false)}
                      className="w-full py-2.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider"
                    >
                      Resume Match
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTouchHudMode('ON');
                        setPaused(false);
                        setHudEditMode(true);
                      }}
                      className="w-full py-2.5 rounded-lg bg-[#0F172A] border border-sky-500/40 text-sky-300 font-semibold text-xs uppercase tracking-wider"
                    >
                      Customize Mobile HUD Layout
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sendWs('match:leave');
                        setPaused(false);
                        setMatchBoot(null);
                        setHud(null);
                        setScreen('LOBBY');
                      }}
                      className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-200 hover:text-red-300 font-semibold text-xs uppercase tracking-wider"
                    >
                      Leave Match to Lobby
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* 5. VICTORY / MATCH RESULTS SCREEN */}
        {screen === 'RESULTS' && matchResult && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#070B12]/88 p-4">
            <div className="w-full max-w-lg rounded-xl bg-[#0B1220] border border-amber-500/50 p-7 space-y-6 text-center shadow-2xl">
              <div className="space-y-1">
                <p className="text-xs tracking-[0.26em] text-sky-400 font-semibold uppercase">
                  {matchResult.mode} · {matchResult.weather}
                </p>
                <h2
                  className={`text-4xl sm:text-5xl font-extrabold tracking-wider uppercase ${
                    matchResult.placement === 1 ? 'text-amber-400' : 'text-white'
                  }`}
                  style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
                >
                  {matchResult.placement === 1 ? 'Shadow Victor' : `Placed #${matchResult.placement}`}
                </h2>
                <p className="text-xs text-slate-400">
                  Winner: <span className="text-slate-200 font-semibold">{matchResult.winnerName}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
                {[
                  { label: 'Placement', val: `#${matchResult.placement}/${matchResult.totalPlayers}` },
                  { label: 'Eliminations', val: matchResult.eliminations },
                  { label: 'Damage', val: matchResult.damageDealt },
                  { label: 'Survival', val: formatClock(matchResult.survivalSeconds) },
                ].map((s) => (
                  <div key={s.label} className="p-3 rounded-lg bg-[#0F172A] border border-slate-800">
                    <div className="text-[11px] text-slate-400">{s.label}</div>
                    <div className="text-lg font-mono tabular-nums font-bold text-white mt-0.5">{s.val}</div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-center gap-6 py-3 rounded-lg bg-[#0F172A] border border-slate-800 font-mono tabular-nums text-sm">
                <span className="text-sky-400 font-bold">+{matchResult.xpEarned} XP</span>
                <span className="text-amber-400 font-bold">+{matchResult.creditsEarned} Credits</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  audioEngine.playUiClick();
                  setMatchResult(null);
                  setScreen('LOBBY');
                }}
                className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm uppercase tracking-wider"
              >
                Return to 3D Lobby
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </GameErrorBoundary>
  );
}
