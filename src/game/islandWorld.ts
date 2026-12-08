import * as THREE from 'three';
import type { TimeOfDayMode, WeatherMode } from '../shared/gameTypes.ts';
import {
  ISLAND_RADIUS,
  WORLD_COLLIDERS,
  getTerrainHeight,
  riverCenterZ,
} from '../shared/islandData.ts';
import type { ProceduralTexturePack, QualitySettings } from './proceduralMaterials.ts';

export interface IslandWorldHandle {
  root: THREE.Group;
  waterUniforms: { uTime: { value: number } };
  safeZoneWall: THREE.Mesh;
  rainPoints: THREE.Points | null;
  radarDish: THREE.Object3D | null;
  updateEnvironment: (
    dt: number,
    elapsed: number,
    timeMode: TimeOfDayMode,
    weather: WeatherMode,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    playerPos: THREE.Vector3,
  ) => void;
  updateSafeZone: (centerX: number, centerZ: number, radius: number) => void;
}

export function buildIslandWorld(
  textures: ProceduralTexturePack,
  quality: QualitySettings,
  isSoftwareGl: boolean,
): IslandWorldHandle {
  const root = new THREE.Group();

  // 1. Displaced Island Terrain Mesh (extends into deep ocean floor so no edge void exists)
  const terrainSize = 1400;
  const segs = quality.foliageDensity < 0.6 ? 120 : 168;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cSand = new THREE.Color(0xb8a37e);
  const cGrass = new THREE.Color(0x3a5a38);
  const cForest = new THREE.Color(0x28422b);
  const cRock = new THREE.Color(0x525b66);
  const cSnowPeak = new THREE.Color(0x8c96a4);
  const cAsphalt = new THREE.Color(0x2d333b);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    // Biome vertex coloring
    const inMetro = Math.hypot(x + 135, z + 135) < 58;
    const inAirfield = Math.abs(x - 255) < 75 && Math.abs(z + 15) < 42;
    if (inMetro || inAirfield) {
      cTmp.copy(cAsphalt);
    } else if (y < 1.8) {
      cTmp.copy(cSand);
    } else if (y > 22) {
      cTmp.copy(cRock).lerp(cSnowPeak, Math.min(1, (y - 22) / 14));
    } else if (y > 11) {
      cTmp.copy(cGrass).lerp(cRock, Math.min(1, (y - 11) / 11));
    } else {
      const forestMix = Math.max(0, Math.min(1, 1 - Math.hypot(x - 175, z - 135) / 110));
      cTmp.copy(cGrass).lerp(cForest, forestMix * 0.75);
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // 2. Realistic Animated Ocean + Serpent River Water (PBR extended via onBeforeCompile)
  const waterUniforms = { uTime: { value: 0 } };
  const waterGeo = new THREE.PlaneGeometry(1800, 1800, 96, 96);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0b3a53,
    roughness: 0.14,
    metalness: 0.45,
    transparent: true,
    opacity: 0.88,
  });
  if (!isSoftwareGl) {
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float w1 = sin(position.x * 0.06 + uTime * 1.4) * 0.16;
           float w2 = cos(position.z * 0.075 + uTime * 1.1) * 0.14;
           transformed.y += w1 + w2;`,
        );
    };
  }
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = 0;
  waterMesh.receiveShadow = true;
  root.add(waterMesh);

  // 3. Airfield Asphalt Runway Strip
  const runwayMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 125),
    new THREE.MeshStandardMaterial({
      map: textures.runway,
      roughness: 0.82,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  runwayMesh.rotation.x = -Math.PI / 2;
  runwayMesh.rotation.z = Math.PI / 2;
  runwayMesh.position.set(255, getTerrainHeight(255, -15) + 0.08, -15);
  runwayMesh.receiveShadow = true;
  root.add(runwayMesh);

  // Abandoned Grounded Cargo Aircraft Fuselage on Runway
  const wreckGroup = new THREE.Group();
  const wreckMat = new THREE.MeshStandardMaterial({ map: textures.metalPanel, color: 0x64748b, roughness: 0.6, metalness: 0.55 });
  const wreckBody = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.8, 19, 12), wreckMat);
  wreckBody.rotation.z = Math.PI / 2;
  wreckBody.position.y = 2.1;
  wreckBody.castShadow = true;
  const wreckWing = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.35, 21), wreckMat);
  wreckWing.position.set(1, 2.3, 0);
  wreckWing.rotation.x = 0.08;
  const wreckTail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.2, 0.35), wreckMat);
  wreckTail.position.set(-8.2, 4.2, 0);
  wreckGroup.add(wreckBody, wreckWing, wreckTail);
  wreckGroup.position.set(272, getTerrainHeight(272, -12), -12);
  wreckGroup.rotation.y = 0.28;
  root.add(wreckGroup);

  // 4. Multi-part Buildings & Structures from WORLD_COLLIDERS
  let radarDish: THREE.Object3D | null = null;
  const concreteMat = new THREE.MeshStandardMaterial({ map: textures.concrete, roughness: 0.85, metalness: 0.1 });
  const metalMat = new THREE.MeshStandardMaterial({ map: textures.metalPanel, roughness: 0.42, metalness: 0.72 });
  const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.84, metalness: 0.05 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f2942,
    roughness: 0.1,
    metalness: 0.9,
  });

  for (const box of WORLD_COLLIDERS) {
    const w = box.maxX - box.minX;
    const d = box.maxZ - box.minZ;
    const h = box.topY - box.baseY;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const bGroup = new THREE.Group();
    bGroup.position.set(cx, box.baseY, cz);

    const tint = new THREE.Color(box.color || '#475569');
    if (box.kind === 'SILO') {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.48, w * 0.48, h, 16), metalMat.clone());
      (silo.material as THREE.MeshStandardMaterial).color.copy(tint);
      silo.position.y = h / 2;
      silo.castShadow = true;
      silo.receiveShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(w * 0.48, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), metalMat);
      dome.position.y = h;
      bGroup.add(silo, dome);
    } else if (box.kind === 'CONTAINER') {
      const cont = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), metalMat.clone());
      (cont.material as THREE.MeshStandardMaterial).color.copy(tint);
      cont.position.y = h / 2;
      cont.castShadow = true;
      cont.receiveShadow = true;
      bGroup.add(cont);
    } else if (box.kind === 'HANGAR') {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.68, d), metalMat.clone());
      (wall.material as THREE.MeshStandardMaterial).color.copy(tint);
      wall.position.y = h * 0.34;
      wall.castShadow = true;
      wall.receiveShadow = true;
      const arch = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.5, w * 0.5, d, 14, 1, false, 0, Math.PI),
        metalMat,
      );
      arch.rotation.z = Math.PI / 2;
      arch.rotation.y = Math.PI / 2;
      arch.scale.set(1, 0.45, 1);
      arch.position.y = h * 0.68;
      bGroup.add(wall, arch);
    } else {
      const isVillage = box.id.startsWith('oak_') || box.id.startsWith('mill_');
      const bodyMat = (isVillage ? woodMat : concreteMat).clone();
      bodyMat.color.copy(tint);
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
      body.position.y = h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      bGroup.add(body);

      // Rooftop / Windows / Architectural Accents
      if (isVillage) {
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(Math.max(w, d) * 0.74, 2.8, 4),
          new THREE.MeshStandardMaterial({ color: 0x3b261d, roughness: 0.85 }),
        );
        roof.rotation.y = Math.PI / 4;
        roof.position.y = h + 1.4;
        roof.castShadow = true;
        bGroup.add(roof);
      } else {
        // Trim cornice + window bands
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.55, d + 0.6), metalMat);
        parapet.position.y = h + 0.25;
        bGroup.add(parapet);

        if (h > 14) {
          for (let fy = 4; fy < h - 2; fy += 4.5) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 1.5, d + 0.14), glassMat);
            band.position.y = fy;
            bGroup.add(band);
          }
          const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 5, 6), metalMat);
          antenna.position.set(w * 0.22, h + 2.5, -d * 0.2);
          bGroup.add(antenna);
        }
      }

      if (box.id === 'bastion_radar') {
        const dishPivot = new THREE.Group();
        dishPivot.position.set(0, h + 1.4, 0);
        const dish = new THREE.Mesh(
          new THREE.SphereGeometry(3.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.4),
          metalMat,
        );
        dish.rotation.x = Math.PI * 0.68;
        dishPivot.add(dish);
        bGroup.add(dishPivot);
        radarDish = dishPivot;
      }
    }

    root.add(bGroup);
  }

  // 5. Twin Steel Truss Bridges across Serpent River
  for (const bx of [-120, 115]) {
    const rz = riverCenterZ(bx);
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(bx, 0, rz);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.55, 42), concreteMat);
    deck.position.y = 3.15;
    deck.receiveShadow = true;
    deck.castShadow = true;
    bridgeGroup.add(deck);

    // Ramps at north & south bridge ends
    for (const dir of [-1, 1]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.5, 13), concreteMat);
      ramp.position.set(0, 2.45, dir * 26.5);
      ramp.rotation.x = dir * 0.11;
      ramp.receiveShadow = true;
      bridgeGroup.add(ramp);
    }

    // Steel truss side rails & overhead arches
    for (const sx of [-5.7, 5.7]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.4, 40), metalMat);
      rail.position.set(sx, 5.1, 0);
      bridgeGroup.add(rail);
    }
    for (let bz = -16; bz <= 16; bz += 8) {
      const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.45, 0.45), metalMat);
      crossBeam.position.set(0, 6.7, bz);
      bridgeGroup.add(crossBeam);
    }
    // Bridge support piers into riverbed
    for (const pz of [-12, 0, 12]) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 6.5, 10), concreteMat);
      pier.position.set(0, 0, pz);
      bridgeGroup.add(pier);
    }
    root.add(bridgeGroup);
  }

  // 6. Instanced Trees & Rocks (scaled by GraphicsPreset)
  const targetTrees = Math.round(420 * quality.foliageDensity);
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.44, 3.6, 7);
  trunkGeo.translate(0, 1.8, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.9 });
  const canopyGeo = new THREE.ConeGeometry(2.3, 5.8, 7);
  canopyGeo.translate(0, 5.2, 0);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });

  const trunkInstances = new THREE.InstancedMesh(trunkGeo, trunkMat, targetTrees);
  const canopyInstances = new THREE.InstancedMesh(canopyGeo, canopyMat, targetTrees);
  trunkInstances.castShadow = true;
  canopyInstances.castShadow = true;
  canopyInstances.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const foliageColor = new THREE.Color();
  let placedTrees = 0;
  let attempts = 0;
  while (placedTrees < targetTrees && attempts < targetTrees * 6) {
    attempts++;
    const angle = ((attempts * 137.5) % 360) * (Math.PI / 180);
    const rad = 25 + ((attempts * 31) % (ISLAND_RADIUS - 65));
    const tx = Math.cos(angle) * rad;
    const tz = Math.sin(angle) * rad;

    // Skip city, airfield, and river
    if (Math.hypot(tx + 135, tz + 135) < 62) continue;
    if (Math.hypot(tx - 255, tz + 15) < 76) continue;
    if (Math.abs(tz - riverCenterZ(tx)) < 25) continue;

    const ty = getTerrainHeight(tx, tz);
    if (ty < 1.8 || ty > 24) continue;

    const s = 0.85 + ((attempts * 17) % 30) * 0.01;
    dummy.position.set(tx, ty - 0.15, tz);
    dummy.rotation.set(0, attempts * 0.7, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();

    trunkInstances.setMatrixAt(placedTrees, dummy.matrix);
    canopyInstances.setMatrixAt(placedTrees, dummy.matrix);
    foliageColor.setHSL(0.31 + ((attempts % 9) - 4) * 0.012, 0.38, 0.22 + (attempts % 5) * 0.025);
    canopyInstances.setColorAt(placedTrees, foliageColor);
    placedTrees++;
  }
  trunkInstances.count = placedTrees;
  canopyInstances.count = placedTrees;
  trunkInstances.instanceMatrix.needsUpdate = true;
  canopyInstances.instanceMatrix.needsUpdate = true;
  if (canopyInstances.instanceColor) canopyInstances.instanceColor.needsUpdate = true;
  trunkInstances.computeBoundingSphere();
  canopyInstances.computeBoundingSphere();
  root.add(trunkInstances, canopyInstances);

  // Instanced Rocks & Boulders
  const targetRocks = Math.round(180 * quality.foliageDensity);
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.08 });
  const rockInstances = new THREE.InstancedMesh(rockGeo, rockMat, targetRocks);
  rockInstances.castShadow = true;
  rockInstances.receiveShadow = true;
  let placedRocks = 0;
  for (let i = 0; i < targetRocks * 4 && placedRocks < targetRocks; i++) {
    const rx = Math.sin(i * 4.7) * (ISLAND_RADIUS - 35);
    const rz = Math.cos(i * 3.1) * (ISLAND_RADIUS - 35);
    const ry = getTerrainHeight(rx, rz);
    if (ry < 0.6) continue;
    const s = 0.7 + (i % 7) * 0.24;
    dummy.position.set(rx, ry + s * 0.35, rz);
    dummy.rotation.set(i * 0.4, i * 0.9, i * 0.2);
    dummy.scale.set(s * 1.2, s * 0.85, s);
    dummy.updateMatrix();
    rockInstances.setMatrixAt(placedRocks, dummy.matrix);
    foliageColor.setRGB(0.34 + (i % 4) * 0.04, 0.37 + (i % 4) * 0.04, 0.41 + (i % 4) * 0.04);
    rockInstances.setColorAt(placedRocks, foliageColor);
    placedRocks++;
  }
  rockInstances.count = placedRocks;
  rockInstances.instanceMatrix.needsUpdate = true;
  if (rockInstances.instanceColor) rockInstances.instanceColor.needsUpdate = true;
  rockInstances.computeBoundingSphere();
  root.add(rockInstances);

  // 7. Translucent Electric-Blue Safe Zone Energy Wall
  const zoneGeo = new THREE.CylinderGeometry(1, 1, 140, 64, 1, true);
  const zoneMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const safeZoneWall = new THREE.Mesh(zoneGeo, zoneMat);
  safeZoneWall.position.y = 55;
  root.add(safeZoneWall);

  // 8. Rain Weather Particles
  let rainPoints: THREE.Points | null = null;
  if (quality.rainCount > 0) {
    const rainGeo = new THREE.BufferGeometry();
    const rainPos = new Float32Array(quality.rainCount * 3);
    for (let i = 0; i < quality.rainCount; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 90;
      rainPos[i * 3 + 1] = Math.random() * 40;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.25,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    rainPoints = new THREE.Points(rainGeo, rainMat);
    rainPoints.visible = false;
    root.add(rainPoints);
  }

  const skyDay = new THREE.Color(0x6ba8d6);
  const skySunset = new THREE.Color(0xc26e45);
  const skyNight = new THREE.Color(0x0b1220);
  const skyRain = new THREE.Color(0x364659);
  const currentSky = new THREE.Color();

  const updateEnvironment = (
    dt: number,
    elapsed: number,
    timeMode: TimeOfDayMode,
    weather: WeatherMode,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    scene: THREE.Scene,
    playerPos: THREE.Vector3,
  ) => {
    waterUniforms.uTime.value = elapsed;
    if (radarDish) {
      radarDish.rotation.y += dt * 0.7;
    }

    // Determine sun angle
    let sunPhase = 0.35; // bright daylight default
    if (timeMode === 'SUNSET') sunPhase = 0.08;
    else if (timeMode === 'NIGHT') sunPhase = -0.35;
    else if (timeMode === 'CYCLE') sunPhase = Math.sin(elapsed * 0.025 + 0.8);

    const sunElev = Math.max(-0.5, sunPhase);
    const sunOrbitAngle = elapsed * 0.025;
    sunLight.position.set(
      playerPos.x + Math.cos(sunOrbitAngle) * 80,
      Math.max(12, sunElev * 110 + 35),
      playerPos.z + Math.sin(sunOrbitAngle) * 60,
    );
    sunLight.target.position.copy(playerPos);
    sunLight.target.updateMatrixWorld();

    if (sunElev < -0.05) {
      currentSky.copy(skyNight);
      sunLight.intensity = 0.35;
      sunLight.color.setHex(0x60a5fa);
      hemiLight.color.setHex(0x1e3a8a);
      hemiLight.groundColor.setHex(0x0f172a);
      hemiLight.intensity = 0.5;
    } else if (sunElev < 0.25 || weather === 'DUSK') {
      currentSky.copy(skySunset);
      sunLight.intensity = 1.35;
      sunLight.color.setHex(0xfbbf24);
      hemiLight.color.setHex(0xf59e0b);
      hemiLight.groundColor.setHex(0x1e293b);
      hemiLight.intensity = 0.65;
    } else {
      currentSky.copy(skyDay);
      sunLight.intensity = 1.65;
      sunLight.color.setHex(0xfff1d6);
      hemiLight.color.setHex(0x8ec5fc);
      hemiLight.groundColor.setHex(0x3a4a35);
      hemiLight.intensity = 0.75;
    }

    if (weather === 'OVERCAST' || weather === 'RAIN') {
      currentSky.lerp(skyRain, 0.7);
      sunLight.intensity *= 0.6;
    }

    scene.background = currentSky;
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.color.copy(currentSky);
      const targetFar = weather === 'OVERCAST' || weather === 'RAIN' ? quality.fogFar * 0.62 : quality.fogFar;
      scene.fog.far = THREE.MathUtils.damp(scene.fog.far, targetFar, 2.5, dt);
    }

    if (rainPoints) {
      rainPoints.visible = weather === 'RAIN';
      if (weather === 'RAIN') {
        rainPoints.position.set(playerPos.x, playerPos.y - 5, playerPos.z);
        const pos = rainPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) - dt * 36;
          if (y < 0) y = 40;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
    }
  };

  const updateSafeZone = (centerX: number, centerZ: number, radius: number) => {
    safeZoneWall.position.x = centerX;
    safeZoneWall.position.z = centerZ;
    safeZoneWall.scale.set(radius, 1, radius);
  };

  return {
    root,
    waterUniforms,
    safeZoneWall,
    rainPoints,
    radarDish,
    updateEnvironment,
    updateSafeZone,
  };
}
