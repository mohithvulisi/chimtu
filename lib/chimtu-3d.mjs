import * as THREE from '../node_modules/three/build/three.module.js';

const PALETTE = {
  skin: 0xf4b986,
  skinShade: 0xcf7f4c,
  skinDeep: 0x8d4c2c,
  hair: 0x342529,
  hairHi: 0x523b42,
  headbandRed: 0xd63d44,
  headbandGold: 0xeab308,
  knotRed: 0x8c242b,
  knotGold: 0xa16207,
  tank: 0x1c202b,
  tankTrim: 0x32394a,
  shorts: 0x395799,
  shortsHi: 0x5c82cf,
  shoeWhite: 0xf1f2f5,
  shoeRed: 0xd63d44,
  darkOutline: 0x14151c,
  eyeWhite: 0xffffff,
  beltMetal: 0x9fb0d1,
  beltGold: 0xffe066,
  dumbbellBar: 0x8592ad,
  dumbbellPlate: 0x4e5970,
  bottleBlue: 0x3a92e8,
  sparkGold: 0xffe066
};

function makeBox(w, h, d, color, { roughness = 0.68, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0 } = {}) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity
  });
  return new THREE.Mesh(geo, mat);
}

function shortestAngleDiff(from, to) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Creates a self-contained Three.js 3D voxel Chimtu rig with full 4-side visibility
 * (front, left/right side profiles, and detailed back side for climbing).
 */
export function createChimtu3D(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvas.clientWidth || 148, canvas.clientHeight || 168, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, (canvas.clientWidth || 148) / (canvas.clientHeight || 168), 0.1, 30);
  camera.position.set(0, 1.48, 4.35);
  camera.lookAt(0, 1.05, 0);

  // Studio 3-point lighting so front, sides, and back muscles pop on light or dark desktops
  const hemiLight = new THREE.HemisphereLight(0xf6f8ff, 0x262c3f, 1.25);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff6ea, 1.45);
  keyLight.position.set(2.5, 4.2, 3.8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7fb4ff, 0.9);
  rimLight.position.set(-2.8, 2.5, -3.2);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xffdfb8, 0.45);
  fillLight.position.set(-2.2, 1.2, 2.6);
  scene.add(fillLight);

  // Ground shadow & 3D shockwave throb rings
  const shadowGeo = new THREE.CircleGeometry(0.62, 24);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0b0d14, transparent: true, opacity: 0.42, depthWrite: false });
  const groundShadow = new THREE.Mesh(shadowGeo, shadowMat);
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.01;
  scene.add(groundShadow);

  const throbGroup = new THREE.Group();
  throbGroup.position.y = 0.02;
  throbGroup.visible = false;
  const ring1Mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.48, 28), ring1Mat);
  ring1.rotation.x = -Math.PI / 2;
  const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x9fb0d1, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.66, 28), ring2Mat);
  ring2.rotation.x = -Math.PI / 2;
  throbGroup.add(ring1, ring2);

  const rubble = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const chunk = makeBox(0.08, 0.08, 0.08, i % 2 === 0 ? 0xffe066 : 0x9fb0d1);
    chunk.userData = { angle, speed: 0.65 + (i % 3) * 0.2 };
    throbGroup.add(chunk);
    rubble.push(chunk);
  }
  scene.add(throbGroup);

  // Root transforms handle facing yaw & squash/hop; bodyRoot holds hips/torso/limbs
  const actorRoot = new THREE.Group();
  scene.add(actorRoot);

  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = 0.68; // hip height above ground
  actorRoot.add(bodyRoot);

  // ---- TORSO (front pecs/abs + back lats/racerback tank + belt) ----
  const torsoGroup = new THREE.Group();
  bodyRoot.add(torsoGroup);

  const coreTorso = makeBox(0.76, 0.72, 0.42, PALETTE.tank);
  coreTorso.position.set(0, 0.38, 0);
  torsoGroup.add(coreTorso);

  // Traps / neck base
  const traps = makeBox(0.62, 0.14, 0.36, PALETTE.skinShade);
  traps.position.set(0, 0.76, 0);
  torsoGroup.add(traps);

  // Front sculpted pecs + 6-pack abs
  const pecLeft = makeBox(0.26, 0.22, 0.08, PALETTE.skin);
  pecLeft.position.set(-0.16, 0.56, 0.21);
  const pecRight = makeBox(0.26, 0.22, 0.08, PALETTE.skin);
  pecRight.position.set(0.16, 0.56, 0.21);
  torsoGroup.add(pecLeft, pecRight);

  for (let row = 0; row < 3; row += 1) {
    for (const side of [-0.1, 0.1]) {
      const ab = makeBox(0.16, 0.11, 0.06, PALETTE.skin);
      ab.position.set(side, 0.38 - row * 0.13, 0.21);
      torsoGroup.add(ab);
    }
  }

  // Front & Back tank straps
  for (const side of [-0.26, 0.26]) {
    const strapFront = makeBox(0.11, 0.36, 0.05, PALETTE.tankTrim);
    strapFront.position.set(side, 0.56, 0.21);
    const strapBack = makeBox(0.12, 0.42, 0.05, PALETTE.tankTrim);
    strapBack.position.set(side * 0.75, 0.52, -0.21);
    torsoGroup.add(strapFront, strapBack);
  }

  // Back side sculpted upper lats & spine groove (clearly visible when climbing!)
  const backLatsLeft = makeBox(0.28, 0.32, 0.06, PALETTE.skin);
  backLatsLeft.position.set(-0.17, 0.54, -0.205);
  const backLatsRight = makeBox(0.28, 0.32, 0.06, PALETTE.skin);
  backLatsRight.position.set(0.17, 0.54, -0.205);
  const racerSpine = makeBox(0.16, 0.58, 0.07, PALETTE.tank);
  racerSpine.position.set(0, 0.42, -0.215);
  const backLower = makeBox(0.56, 0.2, 0.05, PALETTE.skinShade);
  backLower.position.set(0, 0.22, -0.205);
  torsoGroup.add(backLatsLeft, backLatsRight, racerSpine, backLower);

  // Belt + buckle (360 wrap)
  const belt = makeBox(0.8, 0.1, 0.46, PALETTE.darkOutline);
  belt.position.set(0, 0.04, 0);
  const beltBuckleMat = new THREE.MeshStandardMaterial({ color: PALETTE.beltMetal, roughness: 0.35, metalness: 0.45 });
  const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.06), beltBuckleMat);
  beltBuckle.position.set(0, 0.04, 0.23);
  torsoGroup.add(belt, beltBuckle);

  // ---- HEAD (360 hair spikes, wrap-around headband, back knot tails, face) ----
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, 0);
  torsoGroup.add(headGroup);

  const headSkin = makeBox(0.66, 0.56, 0.58, PALETTE.skin);
  headSkin.position.set(0, 0.28, 0);
  headGroup.add(headSkin);

  // Spiky hair cap + back hair coverage
  const hairCap = makeBox(0.7, 0.22, 0.62, PALETTE.hair);
  hairCap.position.set(0, 0.54, -0.02);
  const hairBack = makeBox(0.68, 0.4, 0.14, PALETTE.hair);
  hairBack.position.set(0, 0.36, -0.26);
  const spike1 = makeBox(0.18, 0.14, 0.18, PALETTE.hairHi);
  spike1.position.set(-0.18, 0.66, 0.05);
  const spike2 = makeBox(0.22, 0.16, 0.2, PALETTE.hairHi);
  spike2.position.set(0.12, 0.67, -0.02);
  const spike3 = makeBox(0.16, 0.12, 0.16, PALETTE.hair);
  spike3.position.set(0.0, 0.64, -0.18);
  headGroup.add(hairCap, hairBack, spike1, spike2, spike3);

  // Wrap-around Headband + trailing back knot tails
  const headbandMat = new THREE.MeshStandardMaterial({ color: PALETTE.headbandRed, roughness: 0.55 });
  const knotMat = new THREE.MeshStandardMaterial({ color: PALETTE.knotRed, roughness: 0.6 });
  const headband = new THREE.Mesh(new THREE.BoxGeometry(0.71, 0.12, 0.63), headbandMat);
  headband.position.set(0, 0.44, 0);
  const knotCenter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.12), headbandMat);
  knotCenter.position.set(0, 0.43, -0.34);
  const tailLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.07), knotMat);
  tailLeft.position.set(-0.07, 0.34, -0.38);
  tailLeft.rotation.z = 0.28;
  tailLeft.rotation.x = 0.25;
  const tailRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.07), knotMat);
  tailRight.position.set(0.07, 0.33, -0.38);
  tailRight.rotation.z = -0.32;
  tailRight.rotation.x = 0.3;
  headGroup.add(headband, knotCenter, tailLeft, tailRight);

  // Face features (brows, open eyes, sleep eyes, mouth, wide smile)
  const browLeft = makeBox(0.16, 0.05, 0.04, PALETTE.darkOutline);
  browLeft.position.set(-0.15, 0.33, 0.3);
  const browRight = makeBox(0.16, 0.05, 0.04, PALETTE.darkOutline);
  browRight.position.set(0.15, 0.33, 0.3);

  const eyeOpenGroup = new THREE.Group();
  for (const side of [-0.15, 0.15]) {
    const eye = makeBox(0.11, 0.12, 0.04, PALETTE.darkOutline);
    eye.position.set(side, 0.23, 0.3);
    const glint = makeBox(0.045, 0.045, 0.02, PALETTE.eyeWhite);
    glint.position.set(side - 0.02, 0.26, 0.315);
    eyeOpenGroup.add(eye, glint);
  }

  const eyeSleepGroup = new THREE.Group();
  eyeSleepGroup.visible = false;
  for (const side of [-0.15, 0.15]) {
    const lid = makeBox(0.13, 0.04, 0.04, PALETTE.darkOutline);
    lid.position.set(side, 0.21, 0.3);
    eyeSleepGroup.add(lid);
  }

  const mouth = makeBox(0.18, 0.045, 0.04, PALETTE.skinDeep);
  mouth.position.set(0, 0.1, 0.3);

  const smileWide = makeBox(0.28, 0.075, 0.045, PALETTE.eyeWhite);
  smileWide.position.set(0, 0.1, 0.3);
  smileWide.visible = false;

  headGroup.add(browLeft, browRight, eyeOpenGroup, eyeSleepGroup, mouth, smileWide);

  // Focus aura ring around head when locked in
  const focusAuraMat = new THREE.MeshBasicMaterial({ color: 0x7894ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide });
  const focusAura = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 24), focusAuraMat);
  focusAura.rotation.x = Math.PI / 2;
  focusAura.position.set(0, 0.48, 0);
  focusAura.visible = false;
  headGroup.add(focusAura);

  // ---- MUSCULAR ARMS (+ Dumbbell & Water Bottle on Right Hand) ----
  function buildArm(sideSign) {
    const pivot = new THREE.Group();
    pivot.position.set(sideSign * 0.52, 0.66, 0);

    const delt = makeBox(0.28, 0.24, 0.28, PALETTE.skin);
    delt.position.set(sideSign * 0.02, -0.06, 0);
    const bicep = makeBox(0.26, 0.26, 0.26, PALETTE.skinShade);
    bicep.position.set(sideSign * 0.03, -0.26, 0.02);
    const wristband = makeBox(0.27, 0.09, 0.27, PALETTE.headbandRed);
    wristband.position.set(sideSign * 0.03, -0.43, 0.02);
    const fist = makeBox(0.24, 0.16, 0.24, PALETTE.skin);
    fist.position.set(sideSign * 0.03, -0.54, 0.03);
    pivot.add(delt, bicep, wristband, fist);
    return pivot;
  }

  // Note: Right arm is at local -X (sideSign = -1), Left arm is at local +X (sideSign = +1)
  const rightArmPivot = buildArm(-1);
  const leftArmPivot = buildArm(1);
  torsoGroup.add(rightArmPivot, leftArmPivot);

  // 3D Dumbbell attached to Right Hand
  const dumbbell = new THREE.Group();
  dumbbell.position.set(-0.04, -0.56, 0.12);
  const dbBar = makeBox(0.08, 0.08, 0.52, PALETTE.dumbbellBar, { metalness: 0.5, roughness: 0.35 });
  const dbPlate1 = makeBox(0.22, 0.24, 0.1, PALETTE.dumbbellPlate, { metalness: 0.35 });
  dbPlate1.position.z = 0.22;
  const dbPlate2 = makeBox(0.22, 0.24, 0.1, PALETTE.dumbbellPlate, { metalness: 0.35 });
  dbPlate2.position.z = -0.22;
  dumbbell.add(dbBar, dbPlate1, dbPlate2);
  dumbbell.visible = false;
  rightArmPivot.add(dumbbell);

  // 3D Water Bottle attached to Right Hand
  const bottle = new THREE.Group();
  bottle.position.set(-0.04, -0.48, 0.14);
  const bottleBody = makeBox(0.18, 0.34, 0.18, PALETTE.bottleBlue, { roughness: 0.25 });
  const bottleCap = makeBox(0.1, 0.08, 0.1, PALETTE.shoeWhite);
  bottleCap.position.y = 0.21;
  bottle.add(bottleBody, bottleCap);
  bottle.visible = false;
  rightArmPivot.add(bottle);

  // ---- ATHLETIC LEGS & RED/WHITE SNEAKERS ----
  function buildLeg(sideSign) {
    const pivot = new THREE.Group();
    pivot.position.set(sideSign * 0.21, 0, 0);

    const thigh = makeBox(0.3, 0.36, 0.32, PALETTE.shorts);
    thigh.position.set(0, -0.18, 0);
    const stripe = makeBox(0.04, 0.32, 0.1, PALETTE.shortsHi);
    stripe.position.set(sideSign * 0.155, -0.18, 0);
    const shoeTop = makeBox(0.32, 0.16, 0.38, PALETTE.shoeWhite);
    shoeTop.position.set(0, -0.44, 0.04);
    const shoeAccent = makeBox(0.33, 0.08, 0.18, PALETTE.shoeRed);
    shoeAccent.position.set(0, -0.42, 0.11);
    const sole = makeBox(0.34, 0.08, 0.42, PALETTE.darkOutline);
    sole.position.set(0, -0.56, 0.04);

    pivot.add(thigh, stripe, shoeTop, shoeAccent, sole);
    return pivot;
  }

  const rightLegPivot = buildLeg(-1);
  const leftLegPivot = buildLeg(1);
  bodyRoot.add(rightLegPivot, leftLegPivot);

  // ---- FLOATING 3D SPARKLES & SLEEP Zs ----
  const sparklesGroup = new THREE.Group();
  sparklesGroup.visible = false;
  const sparkleMeshes = [];
  for (const [sx, sy, sz] of [[-0.85, 2.05, 0.2], [0.85, 2.1, -0.1], [0.65, 1.45, 0.45], [-0.7, 1.5, -0.35]]) {
    const sp = makeBox(0.11, 0.11, 0.11, PALETTE.sparkGold, { emissive: PALETTE.sparkGold, emissiveIntensity: 0.45 });
    sp.position.set(sx, sy, sz);
    sparklesGroup.add(sp);
    sparkleMeshes.push(sp);
  }
  scene.add(sparklesGroup);

  const zGroup = new THREE.Group();
  zGroup.visible = false;
  const zCubes = [];
  for (let i = 0; i < 3; i += 1) {
    const zCube = makeBox(0.11 - i * 0.015, 0.11 - i * 0.015, 0.08, 0xcdd9ff, { emissive: 0x9db2ff, emissiveIntensity: 0.35 });
    zCube.userData = { offset: i * 0.6 };
    zGroup.add(zCube);
    zCubes.push(zCube);
  }
  scene.add(zGroup);

  // ---- STATE & ANIMATION LOOP ----
  let currentState = 'idle';
  let facingLeft = false;
  let currentYaw = 0;
  let targetYaw = 0;
  let pointerOffsetX = 0;
  let stateEnteredAt = performance.now();
  let throbLaunchUntil = 0;
  let rafId;
  let lastTime = performance.now();
  let blinkTimer = 0;

  function computeTargetYaw(state, isLeft, hasDirection) {
    switch (state) {
      case 'walking':
        // Moving left -> right side of body faces camera (-90 deg)
        // Moving right -> left side of body faces camera (+90 deg)
        return isLeft ? -Math.PI / 2 : Math.PI / 2;
      case 'climbing':
        // Climbing -> back side of body faces camera (180 deg)
        return Math.PI;
      case 'corner-cling':
        return isLeft ? -Math.PI * 0.72 : Math.PI * 0.72;
      case 'pushups':
        return -Math.PI * 0.32;
      case 'shadowbox':
        return isLeft ? -0.45 : 0.45;
      case 'jumping':
        return hasDirection ? (isLeft ? -Math.PI * 0.44 : Math.PI * 0.44) : 0;
      case 'sitting':
      case 'thud':
      case 'focused':
      case 'flexing':
      case 'working-out':
      case 'hydrating':
      case 'stretching':
      case 'cheering':
      case 'sleeping':
      case 'picked-up':
      case 'dropping':
      case 'idle':
      default:
        return 0;
    }
  }

  function setState(state, isFacingLeft) {
    const nextState = state || 'idle';
    const hasDirection = typeof isFacingLeft === 'boolean';
    if (hasDirection) {
      facingLeft = isFacingLeft;
    }
    if (nextState !== currentState) {
      currentState = nextState;
      stateEnteredAt = performance.now();
    }
    targetYaw = computeTargetYaw(currentState, facingLeft, hasDirection);
  }

  function triggerLaunchThrob() {
    throbLaunchUntil = performance.now() + 480;
  }

  function setRankFlair(flair) {
    const isGold = flair === 'rank-gold' || flair === 'rank-champ';
    const isChamp = flair === 'rank-champ';
    headbandMat.color.setHex(isGold ? PALETTE.headbandGold : PALETTE.headbandRed);
    knotMat.color.setHex(isGold ? PALETTE.knotGold : PALETTE.knotRed);
    beltBuckleMat.color.setHex(isChamp ? PALETTE.beltGold : PALETTE.beltMetal);
    beltBuckleMat.emissive.setHex(isChamp ? 0x5c4a00 : 0x000000);
  }

  function setPointerLook(normX) {
    pointerOffsetX = Math.max(-1, Math.min(1, Number(normX) || 0));
  }

  function resetPose() {
    bodyRoot.position.set(0, 0.68, 0);
    bodyRoot.rotation.set(0, 0, 0);
    bodyRoot.scale.set(1, 1, 1);
    torsoGroup.rotation.set(0, 0, 0);
    headGroup.rotation.set(0, 0, 0);
    rightArmPivot.rotation.set(0, 0, 0);
    leftArmPivot.rotation.set(0, 0, 0);
    rightLegPivot.rotation.set(0, 0, 0);
    leftLegPivot.rotation.set(0, 0, 0);
    browLeft.position.y = 0.33;
    browRight.position.y = 0.33;
    dumbbell.visible = false;
    bottle.visible = false;
    sparklesGroup.visible = false;
    zGroup.visible = false;
    focusAura.visible = false;
    eyeOpenGroup.visible = true;
    eyeSleepGroup.visible = false;
    mouth.visible = true;
    smileWide.visible = false;
  }

  function animate(now) {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const t = now / 1000;
    const stateElapsed = (now - stateEnteredAt) / 1000;

    resetPose();

    // Gentle cursor glance when facing front idle/focused
    const glanceYaw = (currentState === 'idle' || currentState === 'focused') ? pointerOffsetX * 0.28 : 0;
    const desiredYaw = currentState === 'dropping'
      ? Math.sin(t * 10) * 0.4
      : targetYaw + glanceYaw;

    currentYaw += shortestAngleDiff(currentYaw, desiredYaw) * (1 - Math.exp(-12 * dt));
    actorRoot.rotation.y = currentYaw;

    // Blink cycle
    blinkTimer = (blinkTimer + dt) % 4.4;
    if (blinkTimer > 4.22 && currentState !== 'sleeping') {
      eyeOpenGroup.scale.y = 0.14;
    } else {
      eyeOpenGroup.scale.y = 1;
    }

    // Apply per-state 3D animation
    switch (currentState) {
      case 'walking': {
        const stride = Math.sin(t * 13);
        bodyRoot.position.y = 0.68 + Math.abs(Math.cos(t * 13)) * 0.06;
        torsoGroup.rotation.z = stride * 0.05;
        rightLegPivot.rotation.x = stride * 0.62;
        leftLegPivot.rotation.x = -stride * 0.62;
        rightArmPivot.rotation.x = -stride * 0.55;
        leftArmPivot.rotation.x = stride * 0.55;
        break;
      }
      case 'climbing': {
        const climb = Math.sin(t * 11);
        bodyRoot.position.y = 0.68 + Math.abs(climb) * 0.06;
        torsoGroup.rotation.x = -0.14;
        rightArmPivot.rotation.x = -2.25 + climb * 0.55;
        leftArmPivot.rotation.x = -2.25 - climb * 0.55;
        rightLegPivot.rotation.x = -0.45 - climb * 0.42;
        leftLegPivot.rotation.x = -0.45 + climb * 0.42;
        break;
      }
      case 'sitting': {
        bodyRoot.position.y = 0.42 + Math.sin(t * 2.5) * 0.02;
        rightLegPivot.rotation.x = -1.35 + Math.sin(t * 3.8) * 0.18;
        leftLegPivot.rotation.x = -1.35 - Math.sin(t * 3.8) * 0.18;
        rightArmPivot.rotation.z = -0.25 + Math.sin(t * 2.5) * 0.05;
        leftArmPivot.rotation.z = 0.25 - Math.sin(t * 2.5) * 0.05;
        break;
      }
      case 'corner-cling': {
        bodyRoot.position.y = 0.52 + Math.sin(t * 2.8) * 0.02;
        rightArmPivot.rotation.x = -1.75;
        rightArmPivot.rotation.z = -0.35;
        leftArmPivot.rotation.z = 0.3;
        rightLegPivot.rotation.x = -0.7 + Math.sin(t * 3.4) * 0.14;
        leftLegPivot.rotation.x = -0.85 - Math.sin(t * 3.4) * 0.14;
        break;
      }
      case 'flexing': {
        const pump = 0.5 + 0.5 * Math.sin(t * 8);
        bodyRoot.scale.set(1 + pump * 0.07, 1 + pump * 0.03, 1 + pump * 0.06);
        rightArmPivot.rotation.z = -1.35 - pump * 0.22;
        rightArmPivot.rotation.x = -0.45;
        leftArmPivot.rotation.z = 1.35 + pump * 0.22;
        leftArmPivot.rotation.x = -0.45;
        mouth.visible = false;
        smileWide.visible = true;
        sparklesGroup.visible = true;
        break;
      }
      case 'working-out': {
        const curl = 0.5 + 0.5 * Math.sin(t * 6.5);
        dumbbell.visible = true;
        rightArmPivot.rotation.x = -0.25 - curl * 1.45;
        leftArmPivot.rotation.z = 1.25;
        leftArmPivot.rotation.x = -0.3;
        bodyRoot.position.y = 0.68 - curl * 0.03;
        break;
      }
      case 'pushups': {
        const push = 0.5 + 0.5 * Math.sin(t * 6.5);
        bodyRoot.position.set(0, 0.34 + push * 0.24, 0);
        bodyRoot.rotation.x = 1.32;
        rightArmPivot.rotation.x = -1.35;
        rightArmPivot.rotation.z = -0.28 - push * 0.2;
        leftArmPivot.rotation.x = -1.35;
        leftArmPivot.rotation.z = 0.28 + push * 0.2;
        break;
      }
      case 'shadowbox': {
        const jab = Math.sin(t * 14);
        bodyRoot.position.y = 0.68 + Math.abs(jab) * 0.05;
        torsoGroup.rotation.y = jab * 0.28;
        rightArmPivot.rotation.x = -1.1 - Math.max(0, jab) * 0.65;
        leftArmPivot.rotation.x = -1.1 - Math.max(0, -jab) * 0.65;
        browLeft.position.y = 0.31;
        browRight.position.y = 0.31;
        break;
      }
      case 'hydrating': {
        const sip = 0.5 + 0.5 * Math.sin(t * 3.2);
        bottle.visible = true;
        rightArmPivot.rotation.x = -0.4 - sip * 1.65;
        rightArmPivot.rotation.z = 0.25;
        headGroup.rotation.x = -sip * 0.22;
        break;
      }
      case 'stretching': {
        const reach = 0.5 + 0.5 * Math.sin(t * 3.4);
        bodyRoot.scale.set(0.98, 1 + reach * 0.06, 0.98);
        rightArmPivot.rotation.z = -0.7 - reach * 0.95;
        rightArmPivot.rotation.x = -2.45;
        leftArmPivot.rotation.z = 0.7 + reach * 0.95;
        leftArmPivot.rotation.x = -2.45;
        break;
      }
      case 'cheering': {
        const hop = Math.abs(Math.sin(t * 9.5));
        bodyRoot.position.y = 0.68 + hop * 0.24;
        rightArmPivot.rotation.z = -1.1 - hop * 0.5;
        rightArmPivot.rotation.x = -2.3;
        leftArmPivot.rotation.z = 1.1 + hop * 0.5;
        leftArmPivot.rotation.x = -2.3;
        mouth.visible = false;
        smileWide.visible = true;
        sparklesGroup.visible = true;
        break;
      }
      case 'jumping': {
        bodyRoot.position.y = 0.76 + Math.abs(Math.sin(t * 10)) * 0.08;
        rightArmPivot.rotation.x = -2.0;
        rightArmPivot.rotation.z = -0.55;
        leftArmPivot.rotation.x = -2.0;
        leftArmPivot.rotation.z = 0.55;
        rightLegPivot.rotation.x = -0.55;
        leftLegPivot.rotation.x = -0.35;
        mouth.visible = false;
        smileWide.visible = true;
        break;
      }
      case 'dropping':
      case 'picked-up': {
        const flail = Math.sin(t * 18);
        bodyRoot.position.y = 0.72 + Math.abs(flail) * 0.05;
        rightArmPivot.rotation.x = -2.1 + flail * 0.3;
        rightArmPivot.rotation.z = -0.6;
        leftArmPivot.rotation.x = -2.1 - flail * 0.3;
        leftArmPivot.rotation.z = 0.6;
        rightLegPivot.rotation.x = flail * 0.45;
        leftLegPivot.rotation.x = -flail * 0.45;
        break;
      }
      case 'thud': {
        const decay = Math.max(0, 1 - stateElapsed / 1.5);
        const pulse = Math.sin(stateElapsed * 14) * decay;
        bodyRoot.scale.set(1 + Math.max(0, -pulse) * 0.22, 1 - Math.max(0, -pulse) * 0.22, 1 + Math.max(0, -pulse) * 0.22);
        bodyRoot.position.y = 0.68 - Math.max(0, -pulse) * 0.14;
        rightArmPivot.rotation.z = -0.5 * decay;
        leftArmPivot.rotation.z = 0.5 * decay;
        break;
      }
      case 'focused': {
        bodyRoot.position.y = 0.68 + Math.sin(t * 3.2) * 0.02;
        browLeft.position.y = 0.305;
        browRight.position.y = 0.305;
        rightArmPivot.rotation.x = -0.35;
        rightArmPivot.rotation.z = -0.18;
        leftArmPivot.rotation.x = -0.35;
        leftArmPivot.rotation.z = 0.18;
        focusAura.visible = true;
        focusAura.rotation.z = t * 1.4;
        break;
      }
      case 'sleeping': {
        bodyRoot.position.y = 0.65 + Math.sin(t * 1.8) * 0.02;
        torsoGroup.rotation.z = Math.sin(t * 1.8) * 0.05;
        eyeOpenGroup.visible = false;
        eyeSleepGroup.visible = true;
        zGroup.visible = true;
        for (const zc of zCubes) {
          const phase = ((t * 0.55) + zc.userData.offset) % 1.8;
          zc.position.set(0.42 + phase * 0.28, 1.9 + phase * 0.42, 0.2);
          zc.material.opacity = Math.max(0, 1 - phase / 1.8);
          zc.material.transparent = true;
        }
        break;
      }
      case 'idle':
      default: {
        const breathe = Math.sin(t * 2.8);
        bodyRoot.position.y = 0.68 + breathe * 0.025;
        rightArmPivot.rotation.z = -0.12 - breathe * 0.04;
        leftArmPivot.rotation.z = 0.12 + breathe * 0.04;
        break;
      }
    }

    // Sparkles animation
    if (sparklesGroup.visible) {
      for (let i = 0; i < sparkleMeshes.length; i += 1) {
        const sp = sparkleMeshes[i];
        sp.rotation.y = t * 4 + i;
        sp.rotation.x = t * 3 + i;
        const s = 0.65 + 0.45 * Math.sin(t * 9 + i * 1.4);
        sp.scale.setScalar(s);
      }
    }

    // 3D Ground Throbbing shockwave (on landing thud OR high-jump launch)
    const showThud = currentState === 'thud' && stateElapsed < 1.6;
    const showLaunch = now < throbLaunchUntil;
    if (showThud || showLaunch) {
      throbGroup.visible = true;
      const throbTime = showThud ? stateElapsed : (0.48 - (throbLaunchUntil - now) / 1000);
      const pulsePhase = (throbTime * 2.2) % 1;
      const fade = showThud ? Math.max(0, 1 - stateElapsed / 1.6) : 0.85;
      ring1.scale.setScalar(0.6 + pulsePhase * 1.1);
      ring1Mat.opacity = (1 - pulsePhase * 0.7) * fade;
      ring2.scale.setScalar(0.5 + ((pulsePhase + 0.4) % 1) * 1.25);
      ring2Mat.opacity = (1 - ((pulsePhase + 0.4) % 1) * 0.8) * fade;
      for (const chunk of rubble) {
        const arc = Math.sin(Math.min(1, throbTime * 2.2) * Math.PI);
        const dist = (0.35 + throbTime * chunk.userData.speed) * (showThud ? 1 : 0.7);
        chunk.position.set(
          Math.cos(chunk.userData.angle) * dist,
          Math.max(0.03, arc * 0.35),
          Math.sin(chunk.userData.angle) * dist
        );
        chunk.rotation.x += dt * 8;
        chunk.rotation.y += dt * 6;
      }
    } else {
      throbGroup.visible = false;
    }

    // Shadow shrinks slightly when jumping/climbing
    const heightScale = currentState === 'cheering' || currentState === 'jumping' ? 0.78 : 1;
    groundShadow.scale.setScalar(heightScale);

    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(animate);

  return {
    setState,
    setRankFlair,
    triggerLaunchThrob,
    setPointerLook,
    dispose() {
      cancelAnimationFrame(rafId);
      renderer.dispose();
    }
  };
}
