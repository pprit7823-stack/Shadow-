import * as THREE from 'three';
import {
  type AvatarConfig,
  COSMETIC_CATALOG,
  type LootItemState,
  type PlayerPosture,
  type WeaponId,
} from '../shared/gameTypes.ts';

export interface OperativeRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  headGroup: THREE.Group;
  weaponMount: THREE.Group;
  parachuteGroup: THREE.Group;
  shadowDisc: THREE.Mesh;
  currentWeaponId: WeaponId | null;
  walkPhase: number;
}

function findCosmetic(id: string) {
  return COSMETIC_CATALOG.find((c) => c.id === id) || COSMETIC_CATALOG[0];
}

export function createWeaponMesh(weaponId: WeaponId): THREE.Group {
  const group = new THREE.Group();
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.85 });
  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.72 });
  const accentColor =
    weaponId === 'APEX_SNIPER'
      ? 0x38bdf8
      : weaponId === 'PULSE_SHOTGUN'
        ? 0xf59e0b
        : weaponId === 'SPECTRE_SMG'
          ? 0xfbbf24
          : 0x0ea5e9;
  const energyMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  const lengthScale = weaponId === 'APEX_SNIPER' ? 1.45 : weaponId === 'SPECTRE_SMG' ? 0.72 : 1.0;

  // Receiver
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.44 * lengthScale), darkSteel);
  receiver.position.set(0, 0, 0.14 * lengthScale);
  group.add(receiver);

  // Barrel shroud
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.026, 0.42 * lengthScale, 10),
    gunmetal,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, 0.48 * lengthScale);
  group.add(barrel);

  // Stock
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.2), gunmetal);
  stock.position.set(0, -0.01, -0.14);
  group.add(stock);

  // Magazine / grip
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.06), darkSteel);
  grip.rotation.x = 0.22;
  grip.position.set(0, -0.1, 0.04);
  group.add(grip);

  // Glowing energy core rail
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.028, 0.28 * lengthScale), energyMat);
  core.position.set(0, 0.072, 0.18 * lengthScale);
  group.add(core);

  // Optic scope on sniper or assault
  if (weaponId === 'APEX_SNIPER' || weaponId === 'VX_ASSAULT') {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.16, 10), darkSteel);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.105, 0.12);
    group.add(scope);
  }

  return group;
}

export function createOperativeRig(
  avatar: AvatarConfig,
  contactShadowTex: THREE.Texture,
  isDrone = false,
): OperativeRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  if (isDrone) {
    // Multi-part Automated Aegis Security Drone (distinct non-human tactical sentinel)
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.85 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.6 });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 0.75, 12), hullMat);
    pedestal.position.y = 0.42;
    pedestal.castShadow = true;
    bodyPivot.add(pedestal);

    const chassis = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), hullMat);
    chassis.position.y = 1.25;
    chassis.castShadow = true;
    bodyPivot.add(chassis);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 8, 24), trimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.25;
    bodyPivot.add(ring);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.16), eyeMat);
    visor.position.set(0, 1.28, 0.36);
    bodyPivot.add(visor);

    const leftArm = new THREE.Group();
    const rightArm = new THREE.Group();
    rightArm.position.set(0.42, 1.2, 0.1);
    const weaponMount = new THREE.Group();
    weaponMount.add(createWeaponMesh('VX_ASSAULT'));
    rightArm.add(weaponMount);
    bodyPivot.add(leftArm, rightArm);

    const shadowDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3),
      new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false, opacity: 0.45 }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.03;
    root.add(shadowDisc);

    return {
      root,
      bodyPivot,
      leftLeg: new THREE.Group(),
      rightLeg: new THREE.Group(),
      leftArm,
      rightArm,
      headGroup: new THREE.Group(),
      weaponMount,
      parachuteGroup: new THREE.Group(),
      shadowDisc,
      currentWeaponId: 'VX_ASSAULT',
      walkPhase: 0,
    };
  }

  const skin = findCosmetic(avatar.skinId);
  const outfit = findCosmetic(avatar.outfitId);
  const hair = findCosmetic(avatar.hairId);
  const acc = findCosmetic(avatar.accessoryId);
  const chute = findCosmetic(avatar.parachuteId);

  const isFemale = avatar.gender === 'female';
  const torsoWidth = isFemale ? 0.4 : 0.48;
  const shoulderOffset = isFemale ? 0.25 : 0.29;

  const suitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.primaryColor),
    roughness: 0.68,
    metalness: 0.18,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(outfit.primaryColor),
    roughness: 0.38,
    metalness: 0.72,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.secondaryColor),
    emissive: new THREE.Color(skin.secondaryColor),
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.3,
  });
  const skinToneMat = new THREE.MeshStandardMaterial({
    color: 0xd8a484,
    roughness: 0.72,
    metalness: 0.05,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hair.primaryColor),
    roughness: 0.8,
    metalness: 0.05,
  });

  // 1-2. Articulated Legs + Boots
  const makeLeg = (xOffset: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.78, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.42, 10), suitMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.14), armorMat);
    kneePad.position.set(0, -0.4, 0.03);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.068, 0.36, 10), armorMat);
    shin.position.y = -0.56;
    shin.castShadow = true;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.24), armorMat);
    boot.position.set(0, -0.73, 0.04);
    boot.castShadow = true;
    leg.add(thigh, kneePad, shin, boot);
    return leg;
  };
  const leftLeg = makeLeg(-0.11);
  const rightLeg = makeLeg(0.11);
  bodyPivot.add(leftLeg, rightLeg);

  // 3. Pelvis + Tactical Belt
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(torsoWidth * 0.85, 0.18, 0.25), suitMat);
  pelvis.position.y = 0.86;
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  // 4. Torso + Armored Chest Rig + Emissive Core
  const torso = new THREE.Mesh(new THREE.BoxGeometry(torsoWidth, 0.52, 0.28), suitMat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(torsoWidth * 0.94, 0.38, 0.32), armorMat);
  chestPlate.position.y = 1.22;
  chestPlate.castShadow = true;
  const coreLight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.33), accentMat);
  coreLight.position.y = 1.24;
  bodyPivot.add(torso, chestPlate, coreLight);

  // 5. Tactical Backpack
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.18), armorMat);
  backpack.position.set(0, 1.22, -0.22);
  backpack.castShadow = true;
  const packStrip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.2), accentMat);
  packStrip.position.set(0, 1.32, -0.22);
  bodyPivot.add(backpack, packStrip);

  // 6-7. Head + Hair / Helmet + Visor Accessory
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.58, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), skinToneMat);
  head.scale.set(0.92, 1.06, 0.96);
  head.castShadow = true;
  headGroup.add(head);

  if (acc.id === 'acc_helm_gold') {
    const helm = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.25, metalness: 0.85 }),
    );
    helm.scale.set(1, 1.05, 1.04);
    const helmVisor = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.9 }),
    );
    helmVisor.position.set(0, 0.02, 0.11);
    headGroup.add(helm, helmVisor);
  } else {
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.152, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hairCap.position.y = 0.02;
    headGroup.add(hairCap);
    if (isFemale || avatar.hairId === 'hair_amber_braid') {
      const ponytail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.24, 8), hairMat);
      ponytail.rotation.x = 0.45;
      ponytail.position.set(0, -0.05, -0.15);
      headGroup.add(ponytail);
    }
    if (acc.id === 'acc_visor_blue') {
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.23, 0.065, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.1, roughness: 0.1, metalness: 0.8 }),
      );
      visor.position.set(0, 0.02, 0.12);
      headGroup.add(visor);
    }
  }
  bodyPivot.add(headGroup);

  // 8-9. Articulated Arms + Weapon Mount
  const makeArm = (xOffset: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(xOffset, 1.38, 0);
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), armorMat);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.28, 8), suitMat);
    upper.position.y = -0.14;
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.046, 0.26, 8), armorMat);
    fore.position.set(0, -0.36, 0.06);
    fore.rotation.x = -0.35;
    arm.add(pauldron, upper, fore);
    return arm;
  };
  const leftArm = makeArm(-shoulderOffset);
  const rightArm = makeArm(shoulderOffset);
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.44, 0.18);
  rightArm.add(weaponMount);
  bodyPivot.add(leftArm, rightArm);

  // 10. Deployable Parachute Canopy
  const parachuteGroup = new THREE.Group();
  parachuteGroup.position.set(0, 2.25, 0);
  parachuteGroup.visible = false;
  const canopyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(chute.primaryColor),
    roughness: 0.6,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const canopyAccent = new THREE.MeshStandardMaterial({
    color: new THREE.Color(chute.secondaryColor),
    emissive: new THREE.Color(chute.secondaryColor),
    emissiveIntensity: 0.45,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 1.9, 0.7, 14, 1, true, 0, Math.PI),
    canopyMat,
  );
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.y = 0.7;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 2.8), canopyAccent);
  stripe.position.y = 1.48;
  parachuteGroup.add(canopy, stripe);

  const cordMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
  for (const cx of [-0.95, 0.95]) {
    for (const cz of [-0.55, 0.55]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.5, 4), cordMat);
      cord.position.set(cx * 0.5, 0.15, cz * 0.5);
      cord.rotation.z = -cx * 0.4;
      cord.rotation.x = cz * 0.35;
      parachuteGroup.add(cord);
    }
  }
  bodyPivot.add(parachuteGroup);

  // 11. Contact Shadow Disc
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  return {
    root,
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    headGroup,
    weaponMount,
    parachuteGroup,
    shadowDisc,
    currentWeaponId: null,
    walkPhase: 0,
  };
}

export function syncOperativeWeapon(rig: OperativeRig, weaponId: WeaponId | null) {
  if (rig.currentWeaponId === weaponId) return;
  rig.currentWeaponId = weaponId;
  while (rig.weaponMount.children.length > 0) {
    rig.weaponMount.remove(rig.weaponMount.children[0]);
  }
  if (weaponId) {
    rig.weaponMount.add(createWeaponMesh(weaponId));
  }
}

export function animateOperativeRig(
  rig: OperativeRig,
  dt: number,
  speed: number,
  posture: PlayerPosture,
  sprinting: boolean,
) {
  rig.parachuteGroup.visible = posture === 'PARACHUTE';
  rig.shadowDisc.visible = posture !== 'AIRCRAFT' && posture !== 'ELIMINATED';

  if (posture === 'CROUCH') {
    rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, -0.38, 12, dt);
    rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, -0.65, 12, dt);
    rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, 0.55, 12, dt);
  } else if (posture === 'SKYDIVE') {
    rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, 0, 10, dt);
    rig.bodyPivot.rotation.x = THREE.MathUtils.damp(rig.bodyPivot.rotation.x, 1.15, 8, dt);
    rig.leftArm.rotation.z = -0.8;
    rig.rightArm.rotation.z = 0.8;
    return;
  } else {
    rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, 0, 12, dt);
    rig.bodyPivot.rotation.x = THREE.MathUtils.damp(rig.bodyPivot.rotation.x, 0, 10, dt);
  }

  if (speed > 0.35 && (posture === 'STAND' || posture === 'CROUCH')) {
    const strideFreq = sprinting ? 13 : 8.5;
    rig.walkPhase += dt * strideFreq;
    const swing = Math.sin(rig.walkPhase) * (sprinting ? 0.68 : 0.42);
    if (posture !== 'CROUCH') {
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
    }
    rig.leftArm.rotation.x = -swing * 0.65;
    rig.rightArm.rotation.x = rig.currentWeaponId ? -0.95 + swing * 0.12 : swing * 0.65;
    rig.bodyPivot.position.y += Math.abs(Math.cos(rig.walkPhase)) * 0.045;
  } else {
    rig.walkPhase += dt * 2.1;
    const idleBreath = Math.sin(rig.walkPhase) * 0.025;
    if (posture !== 'CROUCH') {
      rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, 0, 10, dt);
      rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, 0, 10, dt);
    }
    rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, idleBreath, 8, dt);
    rig.rightArm.rotation.x = THREE.MathUtils.damp(
      rig.rightArm.rotation.x,
      rig.currentWeaponId ? -0.92 + idleBreath : -idleBreath,
      8,
      dt,
    );
    rig.leftArm.rotation.z = THREE.MathUtils.damp(rig.leftArm.rotation.z, 0.08, 8, dt);
    rig.rightArm.rotation.z = THREE.MathUtils.damp(rig.rightArm.rotation.z, -0.08, 8, dt);
  }
}

export function createTransportAircraft(): THREE.Group {
  const plane = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.85 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.6 });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.0,
  });

  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.6, 22, 12), hullMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.castShadow = true;
  plane.add(fuselage);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(2.1, 4.5, 12), trimMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.z = 13.2;
  plane.add(nose);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(26, 0.45, 4.8), hullMat);
  wing.position.set(0, 0.5, 1.2);
  plane.add(wing);

  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.6, 3.6), trimMat);
  tailFin.position.set(0, 2.6, -9.2);
  plane.add(tailFin);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.35, 2.2), hullMat);
  hStab.position.set(0, 0.8, -9.6);
  plane.add(hStab);

  for (const ex of [-5.8, 5.8]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.72, 4.2, 10), hullMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(ex, -0.2, 2.2);
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.3, 10), beaconMat);
    glow.rotation.x = Math.PI / 2;
    glow.position.set(ex, -0.2, 0);
    plane.add(nacelle, glow);
  }

  return plane;
}

export function createLootCrateMesh(item: LootItemState): THREE.Group {
  const g = new THREE.Group();
  g.position.set(item.x, item.y, item.z);

  const colorHex =
    item.type === 'WEAPON'
      ? 0xf59e0b
      : item.type === 'MEDKIT'
        ? 0x10b981
        : item.type === 'SHIELD_CELL'
          ? 0x38bdf8
          : 0xa855f7;

  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.75 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.45, 0.65), baseMat);
  crate.position.y = 0.24;
  crate.castShadow = true;
  g.add(crate);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.09, 0.68), glowMat);
  strip.position.y = 0.36;
  g.add(strip);

  const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 20), glowMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.04;
  g.add(halo);

  return g;
}
