import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AvatarConfig, GraphicsPreset, WeaponId } from '../shared/gameTypes.ts';
import {
  afterDraw,
  createConfiguredRenderer,
  createProceduralTexturePack,
  detectSoftwareGl,
  installStudioEnvironment,
} from '../game/proceduralMaterials.ts';
import {
  animateOperativeRig,
  createOperativeRig,
  syncOperativeWeapon,
  type OperativeRig,
} from '../game/proceduralModels.ts';

interface LobbyStage3DProps {
  mode: 'INTRO' | 'LOBBY';
  avatar: AvatarConfig;
  previewWeapon: WeaponId;
  graphicsPreset: GraphicsPreset;
}

export function LobbyStage3D({ mode, avatar, previewWeapon, graphicsPreset }: LobbyStage3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const avatarRef = useRef(avatar);
  const weaponRef = useRef(previewWeapon);
  const modeRef = useRef(mode);

  avatarRef.current = avatar;
  weaponRef.current = previewWeapon;
  modeRef.current = mode;

  const rebuildRigFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    rebuildRigFnRef.current?.();
  }, [
    avatar.gender,
    avatar.skinId,
    avatar.outfitId,
    avatar.hairId,
    avatar.accessoryId,
    avatar.parachuteId,
    previewWeapon,
  ]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = createConfiguredRenderer(mount, graphicsPreset, isSoftwareGl);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070b12);
    scene.fog = new THREE.FogExp2(0x070b12, 0.042);

    const envTex = installStudioEnvironment(renderer, scene);
    const textures = createProceduralTexturePack(renderer);

    const camera = new THREE.PerspectiveCamera(
      45,
      (mount.clientWidth || window.innerWidth) / (mount.clientHeight || window.innerHeight),
      0.1,
      120,
    );
    camera.position.set(0, 1.85, 4.7);

    // 3-point Cinematic Gold + Electric-Blue Lighting Rig
    const hemi = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfbbf24, 1.85);
    keyLight.position.set(4.5, 7, 5);
    keyLight.castShadow = !isSoftwareGl && graphicsPreset !== 'LOW';
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimBlue = new THREE.DirectionalLight(0x38bdf8, 1.5);
    rimBlue.position.set(-5, 4, -4);
    scene.add(rimBlue);

    // Tactical Hangar Pedestal Floor
    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.metalPanel,
      color: 0x162032,
      roughness: 0.35,
      metalness: 0.78,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(28, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const dais = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 1.65, 0.16, 36),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.85 }),
    );
    dais.position.y = 0.08;
    dais.receiveShadow = true;
    scene.add(dais);

    const daisRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.52, 0.025, 8, 48),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.6,
      }),
    );
    daisRing.rotation.x = Math.PI / 2;
    daisRing.position.y = 0.16;
    scene.add(daisRing);

    const outerGoldRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.018, 8, 64),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 1.1,
      }),
    );
    outerGoldRing.rotation.x = Math.PI / 2;
    outerGoldRing.position.y = 0.03;
    scene.add(outerGoldRing);

    // Background Hangar Structural Pillars
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.7 });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.4;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 12, 1.2), pillarMat);
      pillar.position.set(Math.cos(ang) * 11, 6, Math.sin(ang) * 11);
      pillar.lookAt(0, 6, 0);
      scene.add(pillar);
    }

    // Atmospheric Smoke & Golden/Blue Ember Particles
    const pCount = 160;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    const pCol = new Float32Array(pCount * 3);
    const cGold = new THREE.Color(0xf59e0b);
    const cBlue = new THREE.Color(0x38bdf8);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 16;
      pPos[i * 3 + 1] = Math.random() * 6;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 14 - 2;
      const c = i % 2 === 0 ? cGold : cBlue;
      pCol[i * 3] = c.r;
      pCol[i * 3 + 1] = c.g;
      pCol[i * 3 + 2] = c.b;
    }
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
    const particles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 0.14,
        map: textures.smokeParticle,
        vertexColors: true,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    scene.add(particles);

    // Operative Character Rig on Dais
    let rig: OperativeRig | null = null;
    const buildRig = () => {
      if (rig) {
        scene.remove(rig.root);
      }
      rig = createOperativeRig(avatarRef.current, textures.contactShadow, false);
      rig.root.position.set(0, 0.16, 0);
      syncOperativeWeapon(rig, weaponRef.current);
      scene.add(rig.root);
    };
    buildRig();
    rebuildRigFnRef.current = buildRig;

    // Interactive orbit rotation on pointer drag in Lobby
    let userYaw = 0.25;
    let dragging = false;
    let lastX = 0;
    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      userYaw += (e.clientX - lastX) * 0.009;
      lastX = e.clientX;
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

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

    const clock = new THREE.Clock();
    let frameId = 0;
    const timerRef = { id: 0 };
    let disposed = false;

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      const isIntro = modeRef.current === 'INTRO';
      if (rig) {
        rig.root.visible = !isIntro;
        if (!isIntro) {
          if (!dragging) userYaw += dt * 0.18;
          rig.root.rotation.y = userYaw;
          animateOperativeRig(rig, dt, 0, 'STAND', false);
        }
      }

      daisRing.rotation.z += dt * 0.35;
      outerGoldRing.rotation.z -= dt * 0.2;

      const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pCount; i++) {
        let py = posAttr.getY(i) + dt * (0.28 + (i % 4) * 0.08);
        if (py > 6.2) py = 0.1;
        posAttr.setY(i, py);
      }
      posAttr.needsUpdate = true;

      if (isIntro) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, Math.sin(elapsed * 0.35) * 1.8, 2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 2.2, 2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, 6.2 - Math.min(1.5, elapsed * 0.25), 2, dt);
        camera.lookAt(0, 1.4, 0);
      } else {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, 0.25, 4, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 1.72, 4, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, 4.35, 4, dt);
        camera.lookAt(0, 1.15, 0);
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
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      resizeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      envTex.dispose();
      renderer.dispose();
    };
  }, [graphicsPreset]);

  return <div ref={mountRef} className="absolute inset-0 w-full h-full" />;
}
