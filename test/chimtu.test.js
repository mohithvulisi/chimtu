const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  readJsonFile,
  writeJsonFile,
  normalizeSettings,
  isPositionVisible,
  parseWmctrlWindows,
  getFloorY,
  isWindowFullscreen,
  computePerchForWindow,
  computeEdgeClimbPlan,
  computeBoxJumpPlan,
  buildEdgeDescendWaypoints,
  filterObscuredWindows,
  pickWanderTarget,
  evaluatePerchedWindow,
  buildMovementWaypoints,
  computeCuteMenuPosition
} = require('../lib/chimtu-core');

test('WINDOW_SIZE is micro 80x92 and normalizeSettings preserves defaults', () => {
  assert.deepEqual(WINDOW_SIZE, { width: 80, height: 92 });
  assert.deepEqual(normalizeSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ soundEnabled: false, pepTalksEnabled: false, roamingEnabled: false }), {
    soundEnabled: false,
    pepTalksEnabled: false,
    roamingEnabled: false
  });
});

test('isPositionVisible checks display workAreas using window bounds', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
  assert.equal(isPositionVisible({ x: 100, y: 100 }, displays), true);
  assert.equal(isPositionVisible({ x: -(WINDOW_SIZE.width - 48), y: -(WINDOW_SIZE.height - 48) }, displays), true);
  assert.equal(isPositionVisible({ x: -500, y: 100 }, displays), false);
  assert.equal(isPositionVisible({ x: Number.NaN, y: 100 }, displays), false);
});

test('parseWmctrlWindows filters sticky panels, tiny windows, other desktops, and Chimtu windows', () => {
  const sample = [
    '0x01000001 -1 0 0 1920 28 host Top Bar',
    '0x02000002  0 120 180 1100 720 host Chimtu',
    '0x02000003  0 100 220 900 600 host Visual Studio Code',
    '0x02000004  1 80 120 800 500 host Other Desktop App',
    '0x02000005  0 40 40 120 80 host Tiny Popup'
  ].join('\n');

  const parsed = parseWmctrlWindows(sample, 0);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].title, 'Visual Studio Code');
});

test('computePerchForWindow, pickWanderTarget, and buildMovementWaypoints plan climb and sit paths', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const win = { id: '0x1', desktop: 0, x: 200, y: 260, width: 1000, height: 600, title: 'Chrome' };
  const perch = computePerchForWindow(win, workArea, WINDOW_SIZE, () => 0.5);
  assert.ok(perch);
  assert.equal(perch.y, 260 - WINDOW_SIZE.height + 16);

  const target = pickWanderTarget({
    currentPos: { x: 100, y: 900 },
    windows: [win],
    workArea,
    windowSize: WINDOW_SIZE,
    lastTargetTitle: '',
    rng: () => 0.1
  });
  assert.equal(target.mode, 'perch');
  assert.equal(target.title, 'Chrome');

  const upWaypoints = buildMovementWaypoints({ x: 100, y: 900 }, target);
  assert.deepEqual(upWaypoints.map((w) => w.animation), ['walking', 'climbing']);

  const downWaypoints = buildMovementWaypoints({ x: target.x, y: target.y }, { x: 800, y: 900 });
  assert.deepEqual(downWaypoints.map((w) => w.animation), ['climbing', 'walking']);
});

test('evaluatePerchedWindow tracks moved windows and detects closed windows', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const perched = { id: '0x1', title: 'Chrome', x: 200, y: 260, width: 1000, height: 600 };
  const petPos = { x: 400, y: 260 - WINDOW_SIZE.height + 16 };

  const shifted = evaluatePerchedWindow(
    perched,
    [{ ...perched, x: 260, y: 300 }],
    workArea,
    petPos,
    WINDOW_SIZE
  );
  assert.equal(shifted.valid, true);
  assert.equal(shifted.moved, true);
  assert.equal(shifted.nextPos.x, 460);
  assert.equal(shifted.nextPos.y, 300 - WINDOW_SIZE.height + 16);

  const closed = evaluatePerchedWindow(perched, [], workArea, petPos, WINDOW_SIZE);
  assert.equal(closed.valid, false);
  assert.equal(closed.reason, 'closed');
});

test('edge climbing traces window edges for normal windows and corners for fullscreen windows', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const floorY = getFloorY(workArea, WINDOW_SIZE);

  const normalWin = { id: '0x1', desktop: 0, x: 300, y: 260, width: 800, height: 500, frameTop: 32, title: 'Terminal' };
  assert.equal(isWindowFullscreen(normalWin, workArea), false);

  const highPlan = computeEdgeClimbPlan(normalWin, { x: 100, y: floorY }, workArea, WINDOW_SIZE, () => 0.2);
  assert.equal(highPlan.mode, 'perch');
  assert.equal(highPlan.y, 260 - 32 - WINDOW_SIZE.height + 16);
  assert.deepEqual(
    highPlan.waypoints.map((w) => w.animation),
    ['walking', 'long-jump', 'climbing', 'walking']
  );

  const groundedWin = { id: '0x3', desktop: 0, x: 300, y: 360, width: 800, height: 700, frameTop: 32, title: 'Editor' };
  const groundPlan = computeEdgeClimbPlan(groundedWin, { x: 100, y: floorY }, workArea, WINDOW_SIZE, () => 0.2);
  assert.deepEqual(
    groundPlan.waypoints.map((w) => w.animation),
    ['walking', 'climbing', 'walking']
  );

  const descend = buildEdgeDescendWaypoints({ x: highPlan.x, y: highPlan.y }, normalWin, workArea, WINDOW_SIZE);
  assert.equal(descend[descend.length - 1].animation, 'climbing');
  assert.equal(descend[descend.length - 1].y, floorY);

  const fullWin = { id: '0x2', desktop: 0, x: 0, y: 28, width: 1920, height: 1052, title: 'Browser', isFullscreen: true };
  assert.equal(isWindowFullscreen(fullWin, workArea), true);

  const prioritized = pickWanderTarget({
    currentPos: { x: 100, y: floorY },
    windows: [fullWin, normalWin],
    workArea,
    windowSize: WINDOW_SIZE,
    rng: () => 0.1
  });
  assert.equal(prioritized.mode, 'perch');
  assert.equal(prioritized.title, 'Terminal');

  const fullscreenTop = pickWanderTarget({
    currentPos: { x: 100, y: floorY },
    windows: [
      { ...normalWin, stackOrder: 0, isActive: false },
      { ...fullWin, stackOrder: 1, isActive: true }
    ],
    workArea,
    windowSize: WINDOW_SIZE,
    rng: () => 0.1
  });
  assert.equal(fullscreenTop.mode, 'corner');
  assert.equal(fullscreenTop.title, 'Browser');

  const cornerPlan = computeEdgeClimbPlan(fullWin, { x: 100, y: floorY }, workArea, WINDOW_SIZE, () => 0.1);
  assert.equal(cornerPlan.mode, 'corner');
  assert.equal(cornerPlan.cornerSide, 'left');
  assert.equal(cornerPlan.x, workArea.x + 4);
  assert.equal(cornerPlan.waypoints[cornerPlan.waypoints.length - 1].animation, 'climbing');

  const cornerCheck = evaluatePerchedWindow(fullWin, [fullWin], workArea, { x: cornerPlan.x, y: cornerPlan.y }, WINDOW_SIZE);
  assert.equal(cornerCheck.valid, true);
  assert.equal(cornerCheck.nextPos.x, workArea.x + 4);
});

test('computeBoxJumpPlan jumps higher onto taller boxes and across to adjacent boxes', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const lowBox = { id: '0x1', x: 100, y: 520, width: 500, height: 320, frameTop: 32, title: 'Low Box' };
  const highBox = { id: '0x2', x: 740, y: 220, width: 500, height: 380, frameTop: 32, title: 'High Box' };
  const sideBox = { id: '0x3', x: 760, y: 520, width: 500, height: 320, frameTop: 32, title: 'Side Box' };

  const curOnLow = { x: 240, y: 520 - 32 - WINDOW_SIZE.height + 16 };
  const climbHigher = computeBoxJumpPlan(highBox, curOnLow, workArea, WINDOW_SIZE, () => 0.2);
  assert.equal(climbHigher.mode, 'perch');
  assert.equal(climbHigher.waypoints[0].animation, 'long-jump');
  assert.ok(climbHigher.waypoints.some((w) => w.animation === 'climbing'));

  const boxToBox = computeBoxJumpPlan(sideBox, curOnLow, workArea, WINDOW_SIZE, () => 0.2);
  assert.equal(boxToBox.mode, 'perch');
  assert.equal(boxToBox.waypoints[0].animation, 'long-jump');
});

test('computeCuteMenuPosition hugs Chimtu inside screen workArea', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const menuSize = { width: 224, height: 268 };

  const rightPet = computeCuteMenuPosition({ x: 1550, y: 12, width: 80, height: 92 }, workArea, menuSize);
  assert.equal(rightPet.x, 1550 - 224 - 6);
  assert.equal(rightPet.y, 34);

  const leftPet = computeCuteMenuPosition({ x: 40, y: 900, width: 80, height: 92 }, workArea, menuSize);
  assert.equal(leftPet.x, 40 + 80 + 6);
  assert.equal(leftPet.y, workArea.y + workArea.height - menuSize.height - 6);
});

test('readJsonFile and writeJsonFile round-trip JSON and fall back on missing or corrupt files', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chimtu-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const missingPath = path.join(tmpDir, 'does-not-exist.json');
  assert.deepEqual(readJsonFile(missingPath, { ok: false }), { ok: false });

  const nestedPath = path.join(tmpDir, 'nested', 'state.json');
  writeJsonFile(nestedPath, { x: 120, y: 340 });
  assert.deepEqual(readJsonFile(nestedPath, null), { x: 120, y: 340 });

  const corruptPath = path.join(tmpDir, 'corrupt.json');
  fs.writeFileSync(corruptPath, '{not valid json');
  assert.deepEqual(readJsonFile(corruptPath, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
});

test('normalizeSettings ignores non-boolean values and merges partial settings', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ soundEnabled: false }), {
    soundEnabled: false,
    pepTalksEnabled: true,
    roamingEnabled: true
  });
  assert.deepEqual(
    normalizeSettings({ soundEnabled: 'yes', pepTalksEnabled: 0, roamingEnabled: null }),
    DEFAULT_SETTINGS
  );
});

test('isPositionVisible handles multi-monitor layouts and empty displays', () => {
  assert.equal(isPositionVisible({ x: 100, y: 100 }, []), false);

  const displays = [
    { workArea: { x: -1920, y: 0, width: 1920, height: 1080 } },
    { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
  ];
  assert.equal(isPositionVisible({ x: -900, y: 500 }, displays), true);
  assert.equal(isPositionVisible({ x: -2500, y: 500 }, displays), false);
});

test('parseWmctrlWindows handles null desktop filter, negative coordinates, and Chimtu Menu', () => {
  const sample = [
    '0x01000001 -1 0 0 1920 28 host Dock',
    '0x02000002  0 -120 180 1100 720 host Left Monitor App',
    '0x02000003  1 100 220 900 600 host Secondary Desktop App',
    '0x02000004  0 400 300 224 268 host Chimtu Menu'
  ].join('\n');

  const allDesktops = parseWmctrlWindows(sample, null);
  assert.deepEqual(
    allDesktops.map((w) => ({ id: w.id, x: w.x, title: w.title })),
    [
      { id: '0x02000002', x: -120, title: 'Left Monitor App' },
      { id: '0x02000003', x: 100, title: 'Secondary Desktop App' }
    ]
  );
});

test('filterObscuredWindows hides windows covered by higher fullscreen windows only', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const hiddenWin = { id: '0x1', x: 200, y: 200, width: 800, height: 500, stackOrder: 0 };
  const fullscreenWin = { id: '0x2', x: 0, y: 28, width: 1920, height: 1052, stackOrder: 1, isFullscreen: true };
  const floatingAbove = { id: '0x3', x: 300, y: 240, width: 600, height: 400, stackOrder: 2 };

  const visible = filterObscuredWindows([hiddenWin, fullscreenWin, floatingAbove], workArea);
  assert.deepEqual(visible.map((w) => w.id), ['0x2', '0x3']);

  const nonFullscreenTop = { id: '0x4', x: 100, y: 150, width: 1000, height: 700, stackOrder: 1 };
  const bothVisible = filterObscuredWindows([hiddenWin, nonFullscreenTop], workArea);
  assert.deepEqual(bothVisible.map((w) => w.id), ['0x1', '0x4']);
});

test('computePerchForWindow and evaluatePerchedWindow handle narrow and missing windows', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  assert.equal(computePerchForWindow(null, workArea), null);
  assert.equal(
    computePerchForWindow({ id: '0x1', x: 200, y: 200, width: 100, height: 200, title: 'Narrow' }, workArea),
    null
  );

  assert.deepEqual(evaluatePerchedWindow(null, [], workArea, { x: 0, y: 0 }), {
    valid: false,
    reason: 'missing'
  });

  const perched = { id: '0x1', title: 'Term', x: 200, y: 260, width: 800, height: 500 };
  const petPos = { x: 400, y: 260 - WINDOW_SIZE.height + 16 };

  const jitter = evaluatePerchedWindow(perched, [{ ...perched, x: 201, y: 261 }], workArea, petPos, WINDOW_SIZE);
  assert.equal(jitter.valid, true);
  assert.equal(jitter.moved, false);

  const shrunk = evaluatePerchedWindow(perched, [{ ...perched, width: 90 }], workArea, petPos, WINDOW_SIZE);
  assert.deepEqual(shrunk, { valid: false, reason: 'too-narrow' });
});

test('edge descent, climb null guards, and box-jump to fullscreen behave safely', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const floorY = getFloorY(workArea, WINDOW_SIZE);

  assert.deepEqual(buildEdgeDescendWaypoints({ x: 300, y: floorY }, null, workArea, WINDOW_SIZE), []);
  assert.equal(computeEdgeClimbPlan(null, { x: 100, y: floorY }, workArea), null);
  assert.equal(computeBoxJumpPlan(null, { x: 100, y: 200 }, workArea), null);

  const fullWin = { id: '0x9', x: 0, y: 28, width: 1920, height: 1052, title: 'Full', isFullscreen: true };
  const jumpToCorner = computeBoxJumpPlan(fullWin, { x: 1500, y: 300 }, workArea, WINDOW_SIZE);
  assert.equal(jumpToCorner.mode, 'corner');
  assert.equal(jumpToCorner.cornerSide, 'right');
  assert.equal(jumpToCorner.waypoints[0].animation, 'long-jump');
});

test('pickWanderTarget falls back to floor wander when no windows exist and avoids tiny hops', () => {
  const workArea = { x: 0, y: 28, width: 1920, height: 1052 };
  const floorY = getFloorY(workArea, WINDOW_SIZE);

  const target = pickWanderTarget({
    currentPos: { x: 20, y: floorY },
    windows: [],
    workArea,
    windowSize: WINDOW_SIZE,
    rng: () => 0.0
  });
  assert.equal(target.mode, 'floor');
  assert.equal(target.y, floorY);
  assert.ok(Math.abs(target.x - 20) >= 60);
  assert.deepEqual(target.waypoints, [{ x: target.x, y: floorY, animation: 'walking' }]);
});

test('computeCuteMenuPosition clamps within non-zero-origin secondary display workArea', () => {
  const secondaryWorkArea = { x: 1920, y: 100, width: 1440, height: 900 };
  const menuSize = { width: 224, height: 268 };

  const nearTopLeft = computeCuteMenuPosition(
    { x: 1922, y: 80, width: 80, height: 92 },
    secondaryWorkArea,
    menuSize
  );
  assert.equal(nearTopLeft.x, 1922 + 80 + 6);
  assert.equal(nearTopLeft.y, 106);

  const nearBottomRight = computeCuteMenuPosition(
    { x: 3270, y: 900, width: 80, height: 92 },
    secondaryWorkArea,
    menuSize
  );
  assert.equal(nearBottomRight.x, 3270 - 224 - 6);
  assert.equal(nearBottomRight.y, 100 + 900 - 268 - 6);
});
