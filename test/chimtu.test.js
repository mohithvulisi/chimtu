const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  normalizeSettings,
  isPositionVisible,
  parseWmctrlWindows,
  getFloorY,
  isWindowFullscreen,
  computePerchForWindow,
  computeEdgeClimbPlan,
  computeBoxJumpPlan,
  buildEdgeDescendWaypoints,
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
