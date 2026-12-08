import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  type GraphicsPreset,
  type LootItemState,
  type NetPlayerState,
  type PlaneState,
  type SafeZoneState,
  type TimeOfDayMode,
  type WeaponId,
  type WeatherMode,
  WEAPON_SPECS,
} from '../shared/gameTypes.ts';
import { getWalkableHeight, resolveHorizontalCollision } from '../shared/islandData.ts';
import { audioEngine } from '../game/audioEngine.ts';
import { buildIslandWorld } from '../game/islandWorld.ts';
import {
  afterDraw,
  createConfiguredRenderer,
  createProceduralTexturePack,
  detectSoftwareGl,
  getQualitySettings,
  installStudioEnvironment,
} from '../game/proceduralMaterials.ts';
import {
  animateOperativeRig,
  createLootCrateMesh,
  createOperativeRig,
  createTransportAircraft,
  syncOperativeWeapon,
  type OperativeRig,
} from '../game/proceduralModels.ts';

export interface VirtualControlState {
  moveX: number;
  moveY: number;
  lookDeltaX: number;
  lookDeltaY: number;
  sprinting: boolean;
  crouching: boolean;
  aiming: boolean;
  firing: boolean;
  jumpPressed: boolean;
  interactPressed: boolean;
  reloadPressed: boolean;
}

export interface MatchHudSnapshot {
  health: number;
  shield: number;
  stamina: number;
  aliveCount: number;
  totalCount: number;
  eliminations: number;
  elapsedSeconds: number;
  posture: NetPlayerState['posture'];
  activeWeapon: WeaponId | null;
  weapons: NetPlayerState['weapons'];
  medkits: number;
  shieldCells: number;
  reloading: boolean;
  nearbyLoot: LootItemState | null;
  safeZone: SafeZoneState;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  playersForMap: Array<{ id: string; x: number; z: number; teamId: number; isDrone?: boolean; alive: boolean }>;
  outsideZone: boolean;
  hitmarkerActive: boolean;
  pointerLocked: boolean;
  killFeed: Array<{ id: string; text: string }>;
}

interface TracerEffect {
  mesh: THREE.Line;
  expiresAt: number;
}

interface BurstEffect {
  points: THREE.Points;
  velocities: Float32Array;
  expiresAt: number;
}

interface BattleRoyaleViewportProps {
  yourId: string;
  initialPlayers: NetPlayerState[];
  initialLoot: LootItemState[];
  initialPlane: PlaneState;
  initialSafeZone: SafeZoneState;
  weather: WeatherMode;
  timeOfDay: TimeOfDayMode;
  graphicsPreset: GraphicsPreset;
  sensitivity: number;
  virtualControlsRef: React.MutableRefObject<VirtualControlState>;
  onHudUpdate: (hud: MatchHudSnapshot) => void;
  sendWs: (type: string, payload?: Record<string, unknown>) => void;
  wsEmitterRef: React.MutableRefObject<((type: string, payload: Record<string, unknown>) => void) | null>;
  paused: boolean;
}

// Pre-allocated math helpers (zero GC inside animation loop)
const _vForward = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vCamTarget = new THREE.Vector3();
const _vCamDesired = new THREE.Vector3();
const _vAimOrigin = new THREE.Vector3();
const _vAimDir = new THREE.Vector3();
const _vPlayerPos = new THREE.Vector3();

export function BattleRoyaleViewport({
  yourId,
  initialPlayers,
  initialLoot,
  initialPlane,
  initialSafeZone,
  weather,
  timeOfDay,
  graphicsPreset,
  sensitivity,
  virtualControlsRef,
  onHudUpdate,
  sendWs,
  wsEmitterRef,
  paused,
}: BattleRoyaleViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  const sensitivityRef = useRef(sensitivity);
  pausedRef.current = paused;
  sensitivityRef.current = sensitivity;

  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareGl();
    const quality = getQualitySettings(graphicsPreset, isSoftwareGl);
    const renderer = createConfiguredRenderer(mount, graphicsPreset, isSoftwareGl);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x6ba8d6);
    scene.fog = new THREE.Fog(0x6ba8d6, 95, quality.fogFar);

    const envTex = installStudioEnvironment(renderer, scene);
    const textures = createProceduralTexturePack(renderer);

    const camera = new THREE.PerspectiveCamera(
      68,
      (mount.clientWidth || window.innerWidth) / (mount.clientHeight || window.innerHeight),
      0.15,
      900,
    );

    const hemiLight = new THREE.HemisphereLight(0x8ec5fc, 0x3a4a35, 0.75);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.65);
    sunLight.castShadow = quality.shadowsEnabled;
    sunLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    sunLight.shadow.camera.left = -75;
    sunLight.shadow.camera.right = 75;
    sunLight.shadow.camera.top = 75;
    sunLight.shadow.camera.bottom = -75;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 260;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const island = buildIslandWorld(textures, quality, isSoftwareGl);
    scene.add(island.root);

    const aircraftMesh = createTransportAircraft();
    aircraftMesh.position.set(initialPlane.x, initialPlane.y, initialPlane.z);
    aircraftMesh.rotation.y = initialPlane.yaw;
    scene.add(aircraftMesh);

    // Local Player State (Client-predicted + server-reconciled)
    const meInit = initialPlayers.find((p) => p.id === yourId) || initialPlayers[0];
    const localState = {
      x: meInit?.x ?? 0,
      y: meInit?.y ?? 165,
      z: meInit?.z ?? 0,
      vy: 0,
      yaw: meInit?.yaw ?? 0,
      pitch: 0.15,
      onGround: false,
      stamina: 100,
      crouching: false,
      posture: meInit?.posture ?? 'AIRCRAFT',
      health: meInit?.health ?? 100,
      shield: meInit?.shield ?? 50,
      activeWeapon: meInit?.activeWeapon ?? null,
      weapons: meInit?.weapons ? [...meInit.weapons] : [],
      medkits: meInit?.medkits ?? 1,
      shieldCells: meInit?.shieldCells ?? 1,
      eliminations: meInit?.eliminations ?? 0,
      reloadingUntil: 0,
    };

    const rigs = new Map<string, OperativeRig>();
    const remoteTargets = new Map<string, NetPlayerState>();
    for (const p of initialPlayers) {
      const rig = createOperativeRig(p.avatar, textures.contactShadow, Boolean(p.isDrone));
      rig.root.position.set(p.x, p.y, p.z);
      syncOperativeWeapon(rig, p.activeWeapon);
      scene.add(rig.root);
      rigs.set(p.id, rig);
      remoteTargets.set(p.id, p);
    }

    // Loot Meshes
    const lootMap = new Map<string, { data: LootItemState; mesh: THREE.Group }>();
    for (const item of initialLoot) {
      const mesh = createLootCrateMesh(item);
      scene.add(mesh);
      lootMap.set(item.id, { data: item, mesh });
    }

    let safeZoneState: SafeZoneState = { ...initialSafeZone };
    let planeState: PlaneState = { ...initialPlane };
    let elapsedMatchSeconds = 0;
    let hitmarkerExpires = 0;
    let cameraShake = 0;
    let lastLocalFireAt = 0;
    let footstepAccum = 0;
    const killFeed: Array<{ id: string; text: string }> = [];
    const tracers: TracerEffect[] = [];
    const bursts: BurstEffect[] = [];

    const spawnBurst = (x: number, y: number, z: number, colorHex: number, count = 22) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
        vel[i * 3] = (Math.random() - 0.5) * 6;
        vel[i * 3 + 1] = Math.random() * 5 + 1;
        vel[i * 3 + 2] = (Math.random() - 0.5) * 6;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({ color: colorHex, size: 0.24, transparent: true, opacity: 0.95 }),
      );
      scene.add(pts);
      bursts.push({ points: pts, velocities: vel, expiresAt: performance.now() + 650 });
    };

    // Server WebSocket Event Handler wired via ref
    wsEmitterRef.current = (type: string, payload: Record<string, unknown>) => {
      if (type === 'match:snapshot') {
        elapsedMatchSeconds = Number(payload.elapsedSeconds || 0);
        if (payload.plane) planeState = payload.plane as PlaneState;
        if (payload.safeZone) safeZoneState = payload.safeZone as SafeZoneState;
        const serverPlayers = (payload.players as NetPlayerState[]) || [];

        for (const sp of serverPlayers) {
          remoteTargets.set(sp.id, sp);
          let rig = rigs.get(sp.id);
          if (!rig) {
            rig = createOperativeRig(sp.avatar, textures.contactShadow, Boolean(sp.isDrone));
            scene.add(rig.root);
            rigs.set(sp.id, rig);
          }
          syncOperativeWeapon(rig, sp.activeWeapon);

          if (sp.id === yourId) {
            localState.health = sp.health;
            localState.shield = sp.shield;
            localState.activeWeapon = sp.activeWeapon;
            localState.weapons = sp.weapons;
            localState.medkits = sp.medkits;
            localState.shieldCells = sp.shieldCells;
            localState.eliminations = sp.eliminations;
            localState.reloadingUntil = sp.reloadingUntil;
            if (sp.posture === 'AIRCRAFT' || sp.posture === 'ELIMINATED') {
              localState.posture = sp.posture;
              localState.x = sp.x;
              localState.y = sp.y;
              localState.z = sp.z;
            } else if (localState.posture === 'AIRCRAFT') {
              localState.posture = sp.posture;
            }
            // Soft reconciliation if server diverged > 3.5m
            if (Math.hypot(sp.x - localState.x, sp.z - localState.z) > 4.0) {
              localState.x = sp.x;
              localState.z = sp.z;
            }
          }
        }
      } else if (type === 'loot:picked') {
        const lid = String(payload.lootId || '');
        const entry = lootMap.get(lid);
        if (entry) {
          scene.remove(entry.mesh);
          lootMap.delete(lid);
          if (payload.byId === yourId) {
            audioEngine.playLootPickup();
          }
        }
      } else if (type === 'loot:spawned') {
        const item = payload as unknown as LootItemState;
        if (!lootMap.has(item.id)) {
          const mesh = createLootCrateMesh(item);
          scene.add(mesh);
          lootMap.set(item.id, { data: item, mesh });
        }
      } else if (type === 'combat:tracer') {
        const from = payload.from as { x: number; y: number; z: number };
        const to = payload.to as { x: number; y: number; z: number };
        const color = String(payload.color || '#38BDF8');
        const pts = [new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(to.x, to.y, to.z)];
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 });
        const line = new THREE.Line(geo, mat);
        scene.add(line);
        tracers.push({ mesh: line, expiresAt: performance.now() + 90 });
        spawnBurst(to.x, to.y, to.z, new THREE.Color(color).getHex(), 10);
      } else if (type === 'combat:hitmarker') {
        hitmarkerExpires = performance.now() + 180;
        const elim = Boolean(payload.eliminated);
        audioEngine.playHitmarker(elim);
      } else if (type === 'player:eliminated') {
        const victimId = String(payload.victimId || '');
        const victim = remoteTargets.get(victimId);
        if (victim) {
          spawnBurst(victim.x, victim.y + 1.1, victim.z, 0x38bdf8, 28);
        }
        const msg = `${payload.attackerName} eliminated ${payload.victimName}`;
        killFeed.unshift({ id: `${Date.now()}_${Math.random()}`, text: msg });
        if (killFeed.length > 5) killFeed.length = 5;
      }
    };

    // Keyboard & Mouse Input
    const keys: Record<string, boolean> = {};
    let mouseDownLeft = false;
    let mouseDownRight = false;
    let jumpBuffered = false;
    let interactBuffered = false;
    let reloadBuffered = false;
    let pointerLocked = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current) return;
      keys[e.code] = true;
      if (e.code === 'Space') jumpBuffered = true;
      if (e.code === 'KeyE') interactBuffered = true;
      if (e.code === 'KeyR') reloadBuffered = true;
      if (e.code === 'KeyC') localState.crouching = !localState.crouching;
      if (e.code === 'KeyF' && localState.posture === 'AIRCRAFT') {
        localState.posture = 'SKYDIVE';
        localState.vy = -10;
        sendWsRef.current('player:eject');
      }
      if (e.code === 'Digit1' && localState.weapons[0]) {
        sendWsRef.current('weapon:switch', { weaponId: localState.weapons[0].weaponId });
      }
      if (e.code === 'Digit2' && localState.weapons[1]) {
        sendWsRef.current('weapon:switch', { weaponId: localState.weapons[1].weaponId });
      }
      if (e.code === 'KeyH') sendWsRef.current('item:use', { kind: 'MEDKIT' });
      if (e.code === 'KeyG') sendWsRef.current('item:use', { kind: 'SHIELD_CELL' });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    const onBlur = () => {
      for (const k of Object.keys(keys)) keys[k] = false;
      mouseDownLeft = false;
      mouseDownRight = false;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (pausedRef.current) return;
      if (e.target === renderer.domElement) {
        if (!pointerLocked && 'requestPointerLock' in renderer.domElement) {
          try {
            renderer.domElement.requestPointerLock();
          } catch {
            // ignore
          }
        }
        if (e.button === 0) mouseDownLeft = true;
        if (e.button === 2) mouseDownRight = true;
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) mouseDownLeft = false;
      if (e.button === 2) mouseDownRight = false;
    };
    const onMouseMove = (e: MouseEvent) => {
      if (!pointerLocked || pausedRef.current) return;
      const sens = 0.0022 * sensitivityRef.current;
      localState.yaw -= e.movementX * sens;
      localState.pitch = Math.max(-1.25, Math.min(1.2, localState.pitch - e.movementY * sens));
    };
    const onPointerLockChange = () => {
      pointerLocked = document.pointerLockElement === renderer.domElement;
    };
    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    onResize();
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(mount);
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    audioEngine.startMatchAmbience();

    const clock = new THREE.Clock();
    let frameId = 0;
    const timerRef = { id: 0 };
    let disposed = false;
    let lastNetSend = 0;
    let lastHudSend = 0;

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      const now = performance.now();

      // Consume buffered virtual touch inputs
      const vc = virtualControlsRef.current;
      if (vc.lookDeltaX !== 0 || vc.lookDeltaY !== 0) {
        const sens = 0.004 * sensitivityRef.current;
        localState.yaw -= vc.lookDeltaX * sens;
        localState.pitch = Math.max(-1.25, Math.min(1.2, localState.pitch - vc.lookDeltaY * sens));
        vc.lookDeltaX = 0;
        vc.lookDeltaY = 0;
      }
      if (vc.jumpPressed) {
        jumpBuffered = true;
        vc.jumpPressed = false;
      }
      if (vc.interactPressed) {
        interactBuffered = true;
        vc.interactPressed = false;
      }
      if (vc.reloadPressed) {
        reloadBuffered = true;
        vc.reloadPressed = false;
      }

      // 1. Update Transport Aircraft
      aircraftMesh.visible = planeState.active;
      if (planeState.active) {
        aircraftMesh.position.x = THREE.MathUtils.damp(aircraftMesh.position.x, planeState.x, 8, dt);
        aircraftMesh.position.y = planeState.y;
        aircraftMesh.position.z = THREE.MathUtils.damp(aircraftMesh.position.z, planeState.z, 8, dt);
        aircraftMesh.rotation.y = planeState.yaw;
      }

      // 2. Local Player Movement & Physics
      const moveForward = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0) - vc.moveY;
      const moveStrafe = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0) + vc.moveX;
      const hasInput = Math.hypot(moveForward, moveStrafe) > 0.05;
      const wantsSprint = (keys['ShiftLeft'] || keys['ShiftRight'] || vc.sprinting) && hasInput && !localState.crouching;
      const sprinting = wantsSprint && localState.stamina > 3;

      if (sprinting && (localState.posture === 'STAND' || localState.posture === 'CROUCH')) {
        localState.stamina = Math.max(0, localState.stamina - dt * 16);
      } else {
        localState.stamina = Math.min(100, localState.stamina + dt * 12);
      }

      const groundY = getWalkableHeight(localState.x, localState.z);
      let moveSpeed = 0;

      if (!pausedRef.current && localState.posture !== 'ELIMINATED') {
        if (localState.posture === 'AIRCRAFT') {
          localState.x = aircraftMesh.position.x;
          localState.y = aircraftMesh.position.y;
          localState.z = aircraftMesh.position.z;
          if (jumpBuffered) {
            jumpBuffered = false;
            localState.posture = 'SKYDIVE';
            localState.vy = -11;
            sendWsRef.current('player:eject');
          }
        } else if (localState.posture === 'SKYDIVE' || localState.posture === 'PARACHUTE') {
          if (jumpBuffered && localState.posture === 'SKYDIVE') {
            jumpBuffered = false;
            localState.posture = 'PARACHUTE';
            sendWsRef.current('player:deploy_chute');
          }
          // Auto-deploy parachute at 36m above ground
          if (localState.posture === 'SKYDIVE' && localState.y - groundY < 36) {
            localState.posture = 'PARACHUTE';
            sendWsRef.current('player:deploy_chute');
          }

          const fallSpeed = localState.posture === 'PARACHUTE' ? -9.5 : -28;
          const glideSpeed = localState.posture === 'PARACHUTE' ? 18 : 14;
          _vForward.set(-Math.sin(localState.yaw), 0, -Math.cos(localState.yaw));
          _vRight.set(Math.cos(localState.yaw), 0, -Math.sin(localState.yaw));

          const dirX = _vForward.x * (moveForward + 0.35) + _vRight.x * moveStrafe;
          const dirZ = _vForward.z * (moveForward + 0.35) + _vRight.z * moveStrafe;
          const dLen = Math.hypot(dirX, dirZ) || 1;
          const nx = localState.x + (dirX / dLen) * glideSpeed * dt;
          const nz = localState.z + (dirZ / dLen) * glideSpeed * dt;
          const resolved = resolveHorizontalCollision(nx, nz, 0.55);
          localState.x = resolved.x;
          localState.z = resolved.z;
          localState.y += fallSpeed * dt;
          const newGround = getWalkableHeight(localState.x, localState.z);
          if (localState.y <= newGround) {
            localState.y = newGround;
            localState.vy = 0;
            localState.posture = 'STAND';
            localState.onGround = true;
          }
        } else {
          // Ground movement (STAND / CROUCH)
          const effectiveCrouch = localState.crouching || vc.crouching;
          localState.posture = effectiveCrouch ? 'CROUCH' : 'STAND';

          const baseSpeed = effectiveCrouch ? 4.4 : sprinting ? 10.2 : 6.8;
          _vForward.set(-Math.sin(localState.yaw), 0, -Math.cos(localState.yaw));
          _vRight.set(Math.cos(localState.yaw), 0, -Math.sin(localState.yaw));

          let dx = _vForward.x * moveForward + _vRight.x * moveStrafe;
          let dz = _vForward.z * moveForward + _vRight.z * moveStrafe;
          const mag = Math.hypot(dx, dz);
          if (mag > 0.01) {
            dx /= mag;
            dz /= mag;
            const step = baseSpeed * Math.min(1, mag) * dt;
            moveSpeed = baseSpeed * Math.min(1, mag);
            const resolved = resolveHorizontalCollision(localState.x + dx * step, localState.z + dz * step, 0.55);
            localState.x = resolved.x;
            localState.z = resolved.z;
          }

          const targetGround = getWalkableHeight(localState.x, localState.z);
          if (jumpBuffered && localState.onGround) {
            localState.vy = 7.4;
            localState.onGround = false;
            jumpBuffered = false;
          } else {
            jumpBuffered = false;
          }

          localState.vy -= 19.6 * dt;
          localState.y += localState.vy * dt;
          if (localState.y <= targetGround) {
            localState.y = targetGround;
            localState.vy = 0;
            localState.onGround = true;
          }

          // Footsteps audio
          if (localState.onGround && moveSpeed > 1.2) {
            footstepAccum += dt * (sprinting ? 2.8 : 1.9);
            if (footstepAccum >= 1) {
              footstepAccum = 0;
              audioEngine.playFootstep(localState.y < 0.15 ? 'WATER' : 'GRASS');
            }
          }
        }
      }

      // 3. Nearby Loot & Interact
      let closestLoot: LootItemState | null = null;
      let closestLootDist = 4.2;
      for (const entry of lootMap.values()) {
        entry.mesh.rotation.y += dt * 1.4;
        const d = Math.hypot(entry.data.x - localState.x, entry.data.z - localState.z);
        if (d < closestLootDist) {
          closestLootDist = d;
          closestLoot = entry.data;
        }
      }
      if (interactBuffered && closestLoot) {
        interactBuffered = false;
        sendWsRef.current('loot:pickup', { lootId: closestLoot.id });
      } else {
        interactBuffered = false;
      }

      if (reloadBuffered) {
        reloadBuffered = false;
        audioEngine.playReload();
        sendWsRef.current('weapon:reload');
      }

      // 4. Camera Rig & Firing
      const aiming = (mouseDownRight || vc.aiming) && localState.posture !== 'AIRCRAFT';
      const targetFov = aiming ? 46 : sprinting ? 74 : 68;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 10, dt);
        camera.updateProjectionMatrix();
      }

      if (localState.posture === 'AIRCRAFT') {
        _vCamTarget.set(aircraftMesh.position.x, aircraftMesh.position.y, aircraftMesh.position.z);
        _vCamDesired.set(
          aircraftMesh.position.x + Math.sin(localState.yaw) * 24,
          aircraftMesh.position.y + 10,
          aircraftMesh.position.z + Math.cos(localState.yaw) * 24,
        );
      } else {
        const camDist = localState.posture === 'SKYDIVE' || localState.posture === 'PARACHUTE' ? 8.5 : aiming ? 2.4 : 4.2;
        const shoulderRight = aiming ? 0.65 : 0.72;
        const eyeHeight = localState.posture === 'CROUCH' ? 1.15 : 1.65;

        _vCamTarget.set(localState.x, localState.y + eyeHeight, localState.z);
        const horizDist = Math.cos(localState.pitch) * camDist;
        const camX =
          localState.x +
          Math.sin(localState.yaw) * horizDist +
          Math.cos(localState.yaw) * shoulderRight;
        const camZ =
          localState.z +
          Math.cos(localState.yaw) * horizDist -
          Math.sin(localState.yaw) * shoulderRight;
        const camY = Math.max(
          getWalkableHeight(camX, camZ) + 0.5,
          localState.y + eyeHeight + Math.sin(localState.pitch) * camDist + 0.35,
        );
        _vCamDesired.set(camX, camY, camZ);
      }

      camera.position.lerp(_vCamDesired, 1 - Math.exp(-16 * dt));
      if (cameraShake > 0.001) {
        camera.position.x += (Math.random() - 0.5) * cameraShake;
        camera.position.y += (Math.random() - 0.5) * cameraShake;
        cameraShake = THREE.MathUtils.damp(cameraShake, 0, 18, dt);
      }
      camera.lookAt(_vCamTarget);

      // Firing
      const wantsFire = (mouseDownLeft || vc.firing) && !pausedRef.current;
      if (
        wantsFire &&
        localState.activeWeapon &&
        (localState.posture === 'STAND' || localState.posture === 'CROUCH') &&
        now >= localState.reloadingUntil
      ) {
        const spec = WEAPON_SPECS[localState.activeWeapon];
        const slot = localState.weapons.find((w) => w.weaponId === localState.activeWeapon);
        if (slot && slot.ammoInMag > 0 && now - lastLocalFireAt >= spec.fireRateMs) {
          lastLocalFireAt = now;
          slot.ammoInMag -= 1;
          cameraShake = spec.id === 'APEX_SNIPER' ? 0.14 : spec.id === 'PULSE_SHOTGUN' ? 0.11 : 0.04;
          audioEngine.playWeaponFire(spec.id);
          camera.getWorldDirection(_vAimDir);
          _vAimOrigin.copy(camera.position);
          sendWsRef.current('weapon:fire', {
            dir: { x: _vAimDir.x, y: _vAimDir.y, z: _vAimDir.z },
          });
        }
      }

      // 5. Update All Operative Rigs (Local + Remote Multiplayer)
      for (const [id, rig] of rigs.entries()) {
        if (id === yourId) {
          rig.root.visible = localState.posture !== 'AIRCRAFT' && localState.posture !== 'ELIMINATED';
          rig.root.position.set(localState.x, localState.y, localState.z);
          rig.root.rotation.y = localState.yaw + Math.PI;
          syncOperativeWeapon(rig, localState.activeWeapon);
          animateOperativeRig(rig, dt, moveSpeed, localState.posture, sprinting);
        } else {
          const rp = remoteTargets.get(id);
          if (!rp) continue;
          rig.root.visible = rp.posture !== 'AIRCRAFT' && rp.posture !== 'ELIMINATED';
          const prevX = rig.root.position.x;
          const prevZ = rig.root.position.z;
          rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, rp.x, 12, dt);
          rig.root.position.y = THREE.MathUtils.damp(rig.root.position.y, rp.y, 12, dt);
          rig.root.position.z = THREE.MathUtils.damp(rig.root.position.z, rp.z, 12, dt);
          rig.root.rotation.y = rp.yaw + (rp.isDrone ? 0 : Math.PI);
          const estSpeed = Math.hypot(rig.root.position.x - prevX, rig.root.position.z - prevZ) / Math.max(0.001, dt);
          animateOperativeRig(rig, dt, estSpeed, rp.posture, rp.sprinting);
        }
      }

      // 6. Update Tracers & Particle Bursts
      for (let i = tracers.length - 1; i >= 0; i--) {
        if (now >= tracers[i].expiresAt) {
          scene.remove(tracers[i].mesh);
          tracers[i].mesh.geometry.dispose();
          tracers.splice(i, 1);
        }
      }
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        if (now >= b.expiresAt) {
          scene.remove(b.points);
          b.points.geometry.dispose();
          bursts.splice(i, 1);
        } else {
          const attr = b.points.geometry.attributes.position as THREE.BufferAttribute;
          for (let j = 0; j < attr.count; j++) {
            attr.setXYZ(
              j,
              attr.getX(j) + b.velocities[j * 3] * dt,
              attr.getY(j) + b.velocities[j * 3 + 1] * dt,
              attr.getZ(j) + b.velocities[j * 3 + 2] * dt,
            );
          }
          attr.needsUpdate = true;
        }
      }

      // 7. Environment, Weather, Safe Zone
      _vPlayerPos.set(localState.x, localState.y, localState.z);
      island.updateEnvironment(dt, elapsed, timeOfDay, weather, sunLight, hemiLight, scene, _vPlayerPos);
      island.updateSafeZone(safeZoneState.centerX, safeZoneState.centerZ, safeZoneState.radius);

      // 8. Send Network Input at 20Hz
      if (now - lastNetSend >= 50 && localState.posture !== 'AIRCRAFT' && localState.posture !== 'ELIMINATED') {
        lastNetSend = now;
        sendWsRef.current('player:input', {
          x: localState.x,
          y: localState.y,
          z: localState.z,
          yaw: localState.yaw,
          pitch: localState.pitch,
          posture: localState.posture,
          sprinting,
        });
      }

      // 9. Update React HUD at ~15Hz
      if (now - lastHudSend >= 66) {
        lastHudSend = now;
        const allPlayers = Array.from(remoteTargets.values());
        const alivePlayers = allPlayers.filter((p) => p.posture !== 'ELIMINATED');
        const distZone = Math.hypot(localState.x - safeZoneState.centerX, localState.z - safeZoneState.centerZ);

        onHudUpdate({
          health: Math.round(localState.health),
          shield: Math.round(localState.shield),
          stamina: Math.round(localState.stamina),
          aliveCount: alivePlayers.length,
          totalCount: allPlayers.length,
          eliminations: localState.eliminations,
          elapsedSeconds: elapsedMatchSeconds,
          posture: localState.posture,
          activeWeapon: localState.activeWeapon,
          weapons: localState.weapons,
          medkits: localState.medkits,
          shieldCells: localState.shieldCells,
          reloading: now < localState.reloadingUntil,
          nearbyLoot: closestLoot,
          safeZone: safeZoneState,
          playerX: localState.x,
          playerZ: localState.z,
          playerYaw: localState.yaw,
          playersForMap: allPlayers.map((p) => ({
            id: p.id,
            x: p.id === yourId ? localState.x : p.x,
            z: p.id === yourId ? localState.z : p.z,
            teamId: p.teamId,
            isDrone: p.isDrone,
            alive: p.posture !== 'ELIMINATED',
          })),
          outsideZone: distZone > safeZoneState.radius,
          hitmarkerActive: now < hitmarkerExpires,
          pointerLocked,
          killFeed: [...killFeed],
        });
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(renderer, tick, timerRef);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timerRef.id);
      audioEngine.stopMatchAmbience();
      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      resizeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      envTex.dispose();
      renderer.dispose();
    };
  }, [yourId, weather, timeOfDay, graphicsPreset]);

  return <div ref={mountRef} className="absolute inset-0 w-full h-full" />;
}
