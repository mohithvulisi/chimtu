import * as THREE from '../node_modules/three/build/three.module.js';

const PALETTE = {
  skin: 0xf4b986,
  skinShade: 0xd9925c,
  skinDeep: 0x8d4c2c,
  hair: 0x2d2024,
  hairHi: 0x4c363d,
  headbandRed: 0xd63d44,
  headbandGold: 0xeab308,
  knotRed: 0x99252b,
  knotGold: 0xa16207,
  shirtBlack: 0x13161f,
  shirtContour: 0x1e2433,
  shirtSeam: 0x2b3347,
  shorts: 0x345291,
  shortsHi: 0x5f87d6,
  sockWhite: 0xeaf0ff,
  shoeWhite: 0xf4f6fa,
  shoeRed: 0xd63d44,
  darkOutline: 0x0f1118,
  eyeWhite: 0xffffff,
  beltMetal: 0x9fb0d1,
  beltGold: 0xffe066,
  dumbbellBar: 0x9aa8c4,
  dumbbellPlate: 0x3f495e,
  bottleBlue: 0x3a92e8,
  bottleHi: 0x7bc4ff,
  sparkGold: 0xffe066
};

function makeBox(w, h, d, color, { roughness = 0.65, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0 } = {}) {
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

/**
 * Creates a compact, detailed Three.js 3D voxel Chimtu rig with full 4-side visibility
 * (front, left/right side profiles, and solid black back side when climbing).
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
  const camera = new THREE.PerspectiveCamera(32, (canvas.clientWidth || 148) / (canvas.clientHeight || 168), 0.1, 30);
  camera.position.set(0, 1.38, 4.95);
  camera.lookAt(0, 0.88, 0);

  // Studio 3-point lighting so black shirt contours & skin muscles read crisply from all 4 sides
  const hemiLight = new THREE.HemisphereLight(0xf8faff, 0x2b3248, 1.35);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.5);
  keyLight.position.set(2.6, 4.4, 3.8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x88baff, 1.05);
  rimLight.position.set(-2.8, 2.8, -3.4);
  scene.add(rimLight);

  const backFillLight = new THREE.DirectionalLight(0xd8e2ff, 0.55);
  backFillLight.position.set(1.8, 2.0, -3.2);
  scene.add(backFillLight);

  // Ground shadow & 3D shockwave throb rings
  const shadowGeo = new THREE.CircleGeometry(0.5, 24);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x090b12, transparent: true, opacity: 0.44, depthWrite: false });
  const groundShadow = new THREE.Mesh(shadowGeo, shadowMat);
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.01;
  scene.add(groundShadow);

  const throbGroup = new THREE.Group();
  throbGroup.position.y = 0.02;
  throbGroup.visible = false;
  const ring1Mat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 28), ring1Mat);
  ring1.rotation.x = -Math.PI / 2;
  const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x9fb0d1, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 28), ring2Mat);
  ring2.rotation.x = -Math.PI / 2;
  throbGroup.add(ring1, ring2);

  const rubble = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    const chunk = makeBox(0.065, 0.065, 0.065, i % 2 === 0 ? 0xffe066 : 0x9fb0d1);
    chunk.userData = { angle, speed: 0.55 + (i % 3) * 0.18 };
    throbGroup.add(chunk);
    rubble.push(chunk);
  }
  scene.add(throbGroup);

  // Scaled down cleanly for compact desktop presence
  const actorRoot = new THREE.Group();
  actorRoot.scale.setScalar(0.76);
  scene.add(actorRoot);

  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = 0.72;
  actorRoot.add(bodyRoot);

  // ---- TORSO: Solid fitted black athletic shirt (all sides) + clean neck & contours ----
  const torsoGroup = new THREE.Group();
  bodyRoot.add(torsoGroup);

  // Main upper/lower black shirt core (V-taper athletic silhouette)
  const shirtUpper = makeBox(0.8, 0.42, 0.44, PALETTE.shirtBlack, { roughness: 0.72 });
  shirtUpper.position.set(0, 0.54, 0);
  const shirtWaist = makeBox(0.7, 0.34, 0.4, PALETTE.shirtBlack, { roughness: 0.72 });
  shirtWaist.position.set(0, 0.21, 0);
  torsoGroup.add(shirtUpper, shirtWaist);

  // Clean tanned neck / traps rising out of collar
  const neck = makeBox(0.32, 0.14, 0.28, PALETTE.skinShade);
  neck.position.set(0, 0.8, 0);
  const collarTrim = makeBox(0.4, 0.05, 0.34, PALETTE.shirtSeam);
  collarTrim.position.set(0, 0.755, 0);
  torsoGroup.add(neck, collarTrim);

  // Front sculpted athletic shirt seams & subtle chest badge (zero bare-skin holes)
  const pecContourLeft = makeBox(0.28, 0.2, 0.03, PALETTE.shirtContour, { roughness: 0.65 });
  pecContourLeft.position.set(-0.17, 0.57, 0.225);
  const pecContourRight = makeBox(0.28, 0.2, 0.03, PALETTE.shirtContour, { roughness: 0.65 });
  pecContourRight.position.set(0.17, 0.57, 0.225);
  const chestStripe = makeBox(0.16, 0.045, 0.02, PALETTE.headbandRed);
  chestStripe.position.set(0.18, 0.6, 0.242);
  const frontSeam = makeBox(0.04, 0.44, 0.025, PALETTE.shirtSeam);
  frontSeam.position.set(0, 0.38, 0.215);
  torsoGroup.add(pecContourLeft, pecContourRight, chestStripe, frontSeam);

  // Back of shirt: 100% solid BLACK with subtle sculpted shoulder-blade seam details
  const backPanelUpper = makeBox(0.74, 0.38, 0.03, PALETTE.shirtBlack, { roughness: 0.74 });
  backPanelUpper.position.set(0, 0.54, -0.225);
  const backShoulderLeft = makeBox(0.26, 0.22, 0.025, PALETTE.shirtContour, { roughness: 0.68 });
  backShoulderLeft.position.set(-0.19, 0.57, -0.235);
  const backShoulderRight = makeBox(0.26, 0.22, 0.025, PALETTE.shirtContour, { roughness: 0.68 });
  backShoulderRight.position.set(0.19, 0.57, -0.235);
  const backSpineSeam = makeBox(0.05, 0.6, 0.025, PALETTE.shirtSeam);
  backSpineSeam.position.set(0, 0.42, -0.228);
  torsoGroup.add(backPanelUpper, backShoulderLeft, backShoulderRight, backSpineSeam);

  // Side shirt gussets (clean side profiles when walking left/right)
  for (const side of [-1, 1]) {
    const sideGusset = makeBox(0.03, 0.58, 0.3, PALETTE.shirtSeam);
    sideGusset.position.set(side * 0.37, 0.4, 0);
    torsoGroup.add(sideGusset);
  }

  // Belt + buckle (360 wrap)
  const belt = makeBox(0.74, 0.09, 0.43, PALETTE.darkOutline, { roughness: 0.5 });
  belt.position.set(0, 0.04, 0);
  const beltBuckleMat = new THREE.MeshStandardMaterial({ color: PALETTE.beltMetal, roughness: 0.32, metalness: 0.55 });
  const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.085, 0.04), beltBuckleMat);
  beltBuckle.position.set(0, 0.04, 0.225);
  torsoGroup.add(belt, beltBuckle);

  // ---- HEAD: Detailed face, ears, layered hair spikes, wrap-around headband + knot ----
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.87, 0);
  torsoGroup.add(headGroup);

  const headSkin = makeBox(0.64, 0.54, 0.58, PALETTE.skin);
  headSkin.position.set(0, 0.27, 0);
  headGroup.add(headSkin);

  // Ears (great detail for left & right side profiles!)
  for (const side of [-1, 1]) {
    const ear = makeBox(0.06, 0.16, 0.12, PALETTE.skinShade);
    ear.position.set(side * 0.34, 0.25, -0.02);
    headGroup.add(ear);
  }

  // Layered 3D spiky hair + full back hair coverage
  const hairCap = makeBox(0.68, 0.18, 0.62, PALETTE.hair);
  hairCap.position.set(0, 0.54, -0.02);
  const hairBack = makeBox(0.67, 0.38, 0.12, PALETTE.hair);
  hairBack.position.set(0, 0.36, -0.27);
  const hairSideLeft = makeBox(0.06, 0.22, 0.2, PALETTE.hair);
  hairSideLeft.position.set(0.32, 0.38, -0.1);
  const hairSideRight = makeBox(0.06, 0.22, 0.2, PALETTE.hair);
  hairSideRight.position.set(-0.32, 0.38, -0.1);
  headGroup.add(hairCap, hairBack, hairSideLeft, hairSideRight);

  const spikes = [
    [-0.2, 0.65, 0.1, 0.16, 0.13, 0.16, 0.18],
    [0.02, 0.68, 0.06, 0.2, 0.17, 0.18, -0.08],
    [0.21, 0.64, 0.08, 0.16, 0.13, 0.16, -0.22],
    [-0.12, 0.66, -0.14, 0.18, 0.14, 0.18, 0.12],
    [0.14, 0.65, -0.16, 0.18, 0.14, 0.18, -0.15]
  ];
  for (const [x, y, z, w, h, d, rz] of spikes) {
    const sp = makeBox(w, h, d, PALETTE.hairHi);
    sp.position.set(x, y, z);
    sp.rotation.z = rz;
    headGroup.add(sp);
  }

  // Wrap-around Headband + back knot & dual tails
  const headbandMat = new THREE.MeshStandardMaterial({ color: PALETTE.headbandRed, roughness: 0.52 });
  const knotMat = new THREE.MeshStandardMaterial({ color: PALETTE.knotRed, roughness: 0.58 });
  const headband = new THREE.Mesh(new THREE.BoxGeometry(0.69, 0.12, 0.63), headbandMat);
  headband.position.set(0, 0.43, 0);
  const headbandRidge = new THREE.Mesh(new THREE.BoxGeometry(0.67, 0.04, 0.64), knotMat);
  headbandRidge.position.set(0, 0.38, 0);
  const knotCenter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.1), headbandMat);
  knotCenter.position.set(0, 0.42, -0.34);
  const tailLeft = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.2, 0.065), knotMat);
  tailLeft.position.set(-0.07, 0.31, -0.38);
  tailLeft.rotation.set(0.28, 0, 0.28);
  const tailRight = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.22, 0.065), knotMat);
  tailRight.position.set(0.07, 0.3, -0.38);
  tailRight.rotation.set(0.32, 0, -0.32);
  headGroup.add(headband, headbandRidge, knotCenter, tailLeft, tailRight);

  // Expressive face (brows, eyes, nose bridge, mouth, wide grin)
  const browLeft = makeBox(0.16, 0.048, 0.04, PALETTE.darkOutline);
  browLeft.position.set(-0.15, 0.33, 0.305);
  browLeft.rotation.z = -0.08;
  const browRight = makeBox(0.16, 0.048, 0.04, PALETTE.darkOutline);
  browRight.position.set(0.15, 0.33, 0.305);
  browRight.rotation.z = 0.08;

  const eyeOpenGroup = new THREE.Group();
  for (const side of [-0.15, 0.15]) {
    const eye = makeBox(0.105, 0.115, 0.035, PALETTE.darkOutline);
    eye.position.set(side, 0.225, 0.302);
    const glint = makeBox(0.042, 0.042, 0.02, PALETTE.eyeWhite);
    glint.position.set(side - 0.022, 0.255, 0.315);
    eyeOpenGroup.add(eye, glint);
  }

  const eyeSleepGroup = new THREE.Group();
  eyeSleepGroup.visible = false;
  for (const side of [-0.15, 0.15]) {
    const lid = makeBox(0.13, 0.038, 0.04, PALETTE.darkOutline);
    lid.position.set(side, 0.205, 0.305);
    eyeSleepGroup.add(lid);
  }

  const nose = makeBox(0.07, 0.065, 0.04, PALETTE.skinShade);
  nose.position.set(0, 0.175, 0.305);

  const mouth = makeBox(0.17, 0.04, 0.035, PALETTE.skinDeep);
  mouth.position.set(0, 0.09, 0.302);

  const smileWide = makeBox(0.26, 0.07, 0.04, PALETTE.eyeWhite);
  smileWide.position.set(0, 0.095, 0.305);
  smileWide.visible = false;

  headGroup.add(browLeft, browRight, eyeOpenGroup, eyeSleepGroup, nose, mouth, smileWide);

  // Focus aura ring around head
  const focusAuraMat = new THREE.MeshBasicMaterial({ color: 0x7894ff, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  const focusAura = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.53, 24), focusAuraMat);
  focusAura.rotation.x = Math.PI / 2;
  focusAura.position.set(0, 0.47, 0);
  focusAura.visible = false;
  headGroup.add(focusAura);

  // ---- MUSCULAR ARMS (short black sleeve cuff + deltoid + bicep + forearm + wristband + fist) ----
  function buildArm(sideSign) {
    const pivot = new THREE.Group();
    pivot.position.set(sideSign * 0.52, 0.66, 0);

    const sleeve = makeBox(0.28, 0.18, 0.3, PALETTE.shirtBlack, { roughness: 0.7 });
    sleeve.position.set(sideSign * 0.01, -0.02, 0);
    const delt = makeBox(0.26, 0.14, 0.26, PALETTE.skin);
    delt.position.set(sideSign * 0.02, -0.14, 0);
    const bicep = makeBox(0.25, 0.18, 0.26, PALETTE.skin);
    bicep.position.set(sideSign * 0.03, -0.26, 0.02);
    const forearm = makeBox(0.22, 0.14, 0.23, PALETTE.skinShade);
    forearm.position.set(sideSign * 0.03, -0.39, 0.025);
    const wristband = makeBox(0.235, 0.08, 0.245, PALETTE.headbandRed);
    wristband.position.set(sideSign * 0.03, -0.47, 0.03);
    const fist = makeBox(0.22, 0.15, 0.22, PALETTE.skin);
    fist.position.set(sideSign * 0.03, -0.57, 0.035);
    const thumb = makeBox(0.08, 0.09, 0.09, PALETTE.skinShade);
    thumb.position.set(-sideSign * 0.07, -0.55, 0.12);

    pivot.add(sleeve, delt, bicep, forearm, wristband, fist, thumb);
    return pivot;
  }

  const rightArmPivot = buildArm(-1);
  const leftArmPivot = buildArm(1);
  torsoGroup.add(rightArmPivot, leftArmPivot);

  // 3D Dumbbell
  const dumbbell = new THREE.Group();
  dumbbell.position.set(-0.04, -0.58, 0.14);
  const dbBar = makeBox(0.08, 0.08, 0.56, PALETTE.dumbbellBar, { metalness: 0.55, roughness: 0.3 });
  const dbPlate1 = makeBox(0.24, 0.24, 0.1, PALETTE.dumbbellPlate, { metalness: 0.35 });
  dbPlate1.position.z = 0.23;
  const dbPlate2 = makeBox(0.24, 0.24, 0.1, PALETTE.dumbbellPlate, { metalness: 0.35 });
  dbPlate2.position.z = -0.23;
  const dbTrim1 = makeBox(0.14, 0.14, 0.12, PALETTE.dumbbellBar, { metalness: 0.5 });
  dbTrim1.position.z = 0.23;
  const dbTrim2 = makeBox(0.14, 0.14, 0.12, PALETTE.dumbbellBar, { metalness: 0.5 });
  dbTrim2.position.z = -0.23;
  dumbbell.add(dbBar, dbPlate1, dbPlate2, dbTrim1, dbTrim2);
  dumbbell.visible = false;
  rightArmPivot.add(dumbbell);

  // 3D Water Bottle
  const bottle = new THREE.Group();
  bottle.position.set(-0.04, -0.5, 0.15);
  const bottleBody = makeBox(0.18, 0.34, 0.18, PALETTE.bottleBlue, { roughness: 0.24 });
  const bottleStripe = makeBox(0.19, 0.09, 0.19, PALETTE.bottleHi, { roughness: 0.2 });
  bottleStripe.position.y = 0.04;
  const bottleCap = makeBox(0.1, 0.08, 0.1, PALETTE.shoeWhite);
  bottleCap.position.y = 0.21;
  bottle.add(bottleBody, bottleStripe, bottleCap);
  bottle.visible = false;
  rightArmPivot.add(bottle);

  // ---- ATHLETIC LEGS, SOCKS & DETAILED SNEAKERS ----
  function buildLeg(sideSign) {
    const pivot = new THREE.Group();
    pivot.position.set(sideSign * 0.2, 0, 0);

    const shortsLeg = makeBox(0.29, 0.28, 0.32, PALETTE.shorts);
    shortsLeg.position.set(0, -0.14, 0);
    const stripe = makeBox(0.04, 0.26, 0.1, PALETTE.shortsHi);
    stripe.position.set(sideSign * 0.15, -0.14, 0);
    const calf = makeBox(0.22, 0.14, 0.23, PALETTE.skinShade);
    calf.position.set(0, -0.33, 0);
    const sock = makeBox(0.24, 0.08, 0.25, PALETTE.sockWhite);
    sock.position.set(0, -0.41, 0);
    const shoeQuarter = makeBox(0.28, 0.13, 0.36, PALETTE.shoeRed);
    shoeQuarter.position.set(0, -0.49, 0.04);
    const shoeToe = makeBox(0.29, 0.09, 0.14, PALETTE.shoeWhite);
    shoeToe.position.set(0, -0.51, 0.19);
    const midsole = makeBox(0.3, 0.06, 0.4, PALETTE.shoeWhite);
    midsole.position.set(0, -0.56, 0.05);
    const sole = makeBox(0.31, 0.05, 0.42, PALETTE.darkOutline);
    sole.position.set(0, -0.61, 0.05);

    pivot.add(shortsLeg, stripe, calf, sock, shoeQuarter, shoeToe, midsole, sole);
    return pivot;
  }

  const rightLegPivot = buildLeg(-1);
  const leftLegPivot = buildLeg(1);
  bodyRoot.add(rightLegPivot, leftLegPivot);

  // ---- FLOATING 3D SPARKLES & SLEEP Zs ----
  const sparklesGroup = new THREE.Group();
  sparklesGroup.visible = false;
  const sparkleMeshes = [];
  for (const [sx, sy, sz] of [[-0.68, 1.65, 0.2], [0.68, 1.7, -0.1], [0.55, 1.15, 0.38], [-0.58, 1.2, -0.3]]) {
    const sp = makeBox(0.09, 0.09, 0.09, PALETTE.sparkGold, { emissive: PALETTE.sparkGold, emissiveIntensity: 0.45 });
    sp.position.set(sx, sy, sz);
    sparklesGroup.add(sp);
    sparkleMeshes.push(sp);
  }
  scene.add(sparklesGroup);

  const zGroup = new THREE.Group();
  zGroup.visible = false;
  const zCubes = [];
  for (let i = 0; i < 3; i += 1) {
    const zCube = makeBox(0.09 - i * 0.012, 0.09 - i * 0.012, 0.07, 0xcdd9ff, { emissive: 0x9db2ff, emissiveIntensity: 0.35 });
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
    bodyRoot.position.set(0, 0.72, 0);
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

    const glanceYaw = (currentState === 'idle' || currentState === 'focused') ? pointerOffsetX * 0.26 : 0;
    const desiredYaw = currentState === 'dropping'
      ? Math.sin(t * 10) * 0.4
      : targetYaw + glanceYaw;

    currentYaw += shortestAngleDiff(currentYaw, desiredYaw) * (1 - Math.exp(-12 * dt));
    actorRoot.rotation.y = currentYaw;

    blinkTimer = (blinkTimer + dt) % 4.4;
    eyeOpenGroup.scale.y = (blinkTimer > 4.22 && currentState !== 'sleeping') ? 0.14 : 1;

    switch (currentState) {
      case 'walking': {
        const stride = Math.sin(t * 13);
        bodyRoot.position.y = 0.72 + Math.abs(Math.cos(t * 13)) * 0.06;
        torsoGroup.rotation.z = stride * 0.05;
        rightLegPivot.rotation.x = stride * 0.62;
        leftLegPivot.rotation.x = -stride * 0.62;
        rightArmPivot.rotation.x = -stride * 0.55;
        leftArmPivot.rotation.x = stride * 0.55;
        break;
      }
      case 'climbing': {
        const climb = Math.sin(t * 11);
        bodyRoot.position.y = 0.72 + Math.abs(climb) * 0.06;
        torsoGroup.rotation.x = -0.14;
        rightArmPivot.rotation.x = -2.25 + climb * 0.55;
        leftArmPivot.rotation.x = -2.25 - climb * 0.55;
        rightLegPivot.rotation.x = -0.45 - climb * 0.42;
        leftLegPivot.rotation.x = -0.45 + climb * 0.42;
        break;
      }
      case 'sitting': {
        bodyRoot.position.y = 0.44 + Math.sin(t * 2.5) * 0.02;
        rightLegPivot.rotation.x = -1.35 + Math.sin(t * 3.8) * 0.18;
        leftLegPivot.rotation.x = -1.35 - Math.sin(t * 3.8) * 0.18;
        rightArmPivot.rotation.z = -0.25 + Math.sin(t * 2.5) * 0.05;
        leftArmPivot.rotation.z = 0.25 - Math.sin(t * 2.5) * 0.05;
        break;
      }
      case 'corner-cling': {
        bodyRoot.position.y = 0.54 + Math.sin(t * 2.8) * 0.02;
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
        bodyRoot.position.y = 0.72 - curl * 0.03;
        break;
      }
      case 'pushups': {
        const push = 0.5 + 0.5 * Math.sin(t * 6.5);
        bodyRoot.position.set(0, 0.36 + push * 0.24, 0);
        bodyRoot.rotation.x = 1.32;
        rightArmPivot.rotation.x = -1.35;
        rightArmPivot.rotation.z = -0.28 - push * 0.2;
        leftArmPivot.rotation.x = -1.35;
        leftArmPivot.rotation.z = 0.28 + push * 0.2;
        break;
      }
      case 'shadowbox': {
        const jab = Math.sin(t * 14);
        bodyRoot.position.y = 0.72 + Math.abs(jab) * 0.05;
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
        bodyRoot.position.y = 0.72 + hop * 0.24;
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
        bodyRoot.position.y = 0.8 + Math.abs(Math.sin(t * 10)) * 0.08;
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
        bodyRoot.position.y = 0.76 + Math.abs(flail) * 0.05;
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
        bodyRoot.position.y = 0.72 - Math.max(0, -pulse) * 0.14;
        rightArmPivot.rotation.z = -0.5 * decay;
        leftArmPivot.rotation.z = 0.5 * decay;
        break;
      }
      case 'focused': {
        bodyRoot.position.y = 0.72 + Math.sin(t * 3.2) * 0.02;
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
        bodyRoot.position.y = 0.69 + Math.sin(t * 1.8) * 0.02;
        torsoGroup.rotation.z = Math.sin(t * 1.8) * 0.05;
        eyeOpenGroup.visible = false;
        eyeSleepGroup.visible = true;
        zGroup.visible = true;
        for (const zc of zCubes) {
          const phase = ((t * 0.55) + zc.userData.offset) % 1.8;
          zc.position.set(0.32 + phase * 0.24, 1.52 + phase * 0.36, 0.18);
          zc.material.opacity = Math.max(0, 1 - phase / 1.8);
          zc.material.transparent = true;
        }
        break;
      }
      case 'idle':
      default: {
        const breathe = Math.sin(t * 2.8);
        bodyRoot.position.y = 0.72 + breathe * 0.025;
        rightArmPivot.rotation.z = -0.12 - breathe * 0.04;
        leftArmPivot.rotation.z = 0.12 + breathe * 0.04;
        break;
      }
    }

    if (sparklesGroup.visible) {
      for (let i = 0; i < sparkleMeshes.length; i += 1) {
        const sp = sparkleMeshes[i];
        sp.rotation.y = t * 4 + i;
        sp.rotation.x = t * 3 + i;
        sp.scale.setScalar(0.65 + 0.45 * Math.sin(t * 9 + i * 1.4));
      }
    }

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
        const dist = (0.3 + throbTime * chunk.userData.speed) * (showThud ? 1 : 0.7);
        chunk.position.set(
          Math.cos(chunk.userData.angle) * dist,
          Math.max(0.03, arc * 0.3),
          Math.sin(chunk.userData.angle) * dist
        );
        chunk.rotation.x += dt * 8;
        chunk.rotation.y += dt * 6;
      }
    } else {
      throbGroup.visible = false;
    }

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
