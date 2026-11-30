const fs = require('fs');
const path = require('path');

const WINDOW_SIZE = { width: 80, height: 92 };

const DEFAULT_SETTINGS = {
  soundEnabled: true,
  pepTalksEnabled: true,
  roamingEnabled: true
};

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

function normalizeSettings(raw = {}) {
  return {
    soundEnabled: typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    pepTalksEnabled: typeof raw?.pepTalksEnabled === 'boolean' ? raw.pepTalksEnabled : DEFAULT_SETTINGS.pepTalksEnabled,
    roamingEnabled: typeof raw?.roamingEnabled === 'boolean' ? raw.roamingEnabled : DEFAULT_SETTINGS.roamingEnabled
  };
}

function isPositionVisible(position, displays = [], windowSize = WINDOW_SIZE) {
  const x = position?.x;
  const y = position?.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

  const minVisible = 48;
  return displays.some(({ workArea }) => (
    x >= workArea.x - (windowSize.width - minVisible)
    && x <= workArea.x + workArea.width - minVisible
    && y >= workArea.y - (windowSize.height - minVisible)
    && y <= workArea.y + workArea.height - minVisible
  ));
}

function parseWmctrlWindows(stdout = '', currentDesktop = null) {
  const results = [];
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^(0x[0-9a-f]+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+\S+\s+(.+)$/i);
    if (!match) continue;
    const [, id, deskStr, xStr, yStr, wStr, hStr, rawTitle] = match;
    const desktop = Number(deskStr);
    const x = Number(xStr);
    const y = Number(yStr);
    const width = Number(wStr);
    const height = Number(hStr);
    const title = rawTitle.trim();

    if (desktop === -1) continue;
    if (currentDesktop !== null && desktop !== currentDesktop) continue;
    if (width < 220 || height < 140) continue;
    if (!title || title === 'Chimtu' || title === 'Chimtu Menu') continue;

    results.push({ id, desktop, x, y, width, height, title });
  }
  return results;
}

function getFloorY(workArea, windowSize = WINDOW_SIZE) {
  return workArea.y + workArea.height - windowSize.height - 4;
}

/**
 * Determines whether a window is fullscreen or maximized across the work area.
 */
function isWindowFullscreen(win, workArea) {
  if (!win || !workArea) return false;
  if (win.isFullscreen || win.isMaximized) return true;
  return (
    win.x <= workArea.x + 24
    && win.y <= workArea.y + 24
    && win.width >= workArea.width - 48
    && win.height >= workArea.height - 48
  );
}

/**
 * Picks left or right vertical edge X coordinates for climbing a window edge.
 */
function getWindowEdgeColumns(win, workArea, windowSize = WINDOW_SIZE) {
  const minScreenX = workArea.x + 4;
  const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);
  const leftEdgeX = Math.min(maxScreenX, Math.max(minScreenX, win.x - Math.round(windowSize.width * 0.52)));
  const rightEdgeX = Math.min(maxScreenX, Math.max(minScreenX, win.x + win.width - Math.round(windowSize.width * 0.48)));
  return { minScreenX, maxScreenX, leftEdgeX, rightEdgeX };
}

/**
 * Builds edge-only waypoints for descending from a perched window or corner back to the floor.
 */
function buildEdgeDescendWaypoints(currentPos, perchedWin, workArea, windowSize = WINDOW_SIZE) {
  const floorY = getFloorY(workArea, windowSize);
  if (!currentPos || currentPos.y >= floorY - 8) return [];

  if (!perchedWin || isWindowFullscreen(perchedWin, workArea)) {
    const minScreenX = workArea.x + 4;
    const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);
    const cornerX = Math.abs(currentPos.x - minScreenX) <= Math.abs(currentPos.x - maxScreenX)
      ? minScreenX
      : maxScreenX;
    const steps = [];
    if (Math.abs(currentPos.x - cornerX) > 12) {
      steps.push({ x: cornerX, y: currentPos.y, animation: 'walking' });
    }
    steps.push({ x: cornerX, y: floorY, animation: 'climbing' });
    return steps;
  }

  const { leftEdgeX, rightEdgeX } = getWindowEdgeColumns(perchedWin, workArea, windowSize);
  const edgeX = Math.abs(currentPos.x - leftEdgeX) <= Math.abs(currentPos.x - rightEdgeX)
    ? leftEdgeX
    : rightEdgeX;
  const steps = [];
  if (Math.abs(currentPos.x - edgeX) > 10) {
    steps.push({ x: edgeX, y: currentPos.y, animation: 'walking' });
  }
  steps.push({ x: edgeX, y: floorY, animation: 'climbing' });
  return steps;
}

/**
 * Plans an edge-only climb onto a window top edge, or corner-only climb for fullscreen windows.
 */
function computeEdgeClimbPlan(win, currentPos, workArea, windowSize = WINDOW_SIZE, rng = Math.random, perchedWin = null) {
  if (!win || !workArea) return null;
  const floorY = getFloorY(workArea, windowSize);
  const pos = currentPos || { x: workArea.x + 12, y: floorY };
  const descend = buildEdgeDescendWaypoints(pos, perchedWin, workArea, windowSize);
  const startAfterDescend = descend.length > 0 ? descend[descend.length - 1] : pos;
  const startX = startAfterDescend.x;
  const startY = startAfterDescend.y;

  if (isWindowFullscreen(win, workArea)) {
    const minScreenX = workArea.x + 4;
    const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);
    const useLeft = Math.abs(startX - minScreenX) <= Math.abs(startX - maxScreenX)
      ? rng() < 0.75
      : rng() < 0.25;
    const cornerX = useLeft ? minScreenX : maxScreenX;
    const cornerY = Math.min(floorY, Math.max(workArea.y + 16, win.y + 16));
    const waypoints = [...descend];
    if (Math.abs(startY - floorY) > 8) {
      waypoints.push({ x: startX, y: floorY, animation: 'climbing' });
    }
    if (Math.abs(startX - cornerX) > 10) {
      waypoints.push({ x: cornerX, y: floorY, animation: 'walking' });
    }
    waypoints.push({
      x: cornerX,
      y: cornerY,
      animation: 'climbing',
      facingLeft: useLeft
    });
    return {
      x: cornerX,
      y: cornerY,
      mode: 'corner',
      cornerSide: useLeft ? 'left' : 'right',
      title: win.title,
      window: win,
      waypoints
    };
  }

  const { leftEdgeX, rightEdgeX } = getWindowEdgeColumns(win, workArea, windowSize);
  const perch = computePerchForWindow(win, workArea, windowSize, rng);
  if (!perch) return null;

  const chooseLeft = Math.abs(startX - leftEdgeX) <= Math.abs(startX - rightEdgeX);
  const edgeX = chooseLeft ? leftEdgeX : rightEdgeX;
  const topY = Math.min(floorY, perch.y);
  const minTopX = Math.max(workArea.x + 8, win.x + 16);
  const maxTopX = Math.min(workArea.x + workArea.width - windowSize.width - 8, win.x + win.width - windowSize.width - 16);
  const cornerInset = Math.round(18 + rng() * 44);
  const rawSitX = chooseLeft ? win.x + cornerInset : win.x + win.width - windowSize.width - cornerInset;
  const sitX = Math.min(maxTopX, Math.max(minTopX, rawSitX));

  const winBottom = win.y + win.height;
  const rawGrabY = winBottom - Math.round(windowSize.height * 0.45);
  const grabY = Math.min(floorY, Math.max(topY, rawGrabY));
  const needsLongJump = floorY - grabY > 28;
  const minScreenX = workArea.x + 4;
  const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);

  const waypoints = [...descend];
  if (Math.abs(startY - floorY) > 8) {
    waypoints.push({ x: startX, y: floorY, animation: 'climbing' });
  }

  if (needsLongJump) {
    const preferredTakeoff = chooseLeft ? edgeX - 88 : edgeX + 88;
    const altTakeoff = chooseLeft ? edgeX + 72 : edgeX - 72;
    const clampedPreferred = Math.min(maxScreenX, Math.max(minScreenX, preferredTakeoff));
    const takeoffX = Math.abs(clampedPreferred - edgeX) >= 36
      ? clampedPreferred
      : Math.min(maxScreenX, Math.max(minScreenX, altTakeoff));

    if (Math.abs(startX - takeoffX) > 10) {
      waypoints.push({ x: takeoffX, y: floorY, animation: 'walking' });
    }
    const jumpFacingLeft = edgeX < takeoffX;
    waypoints.push({
      x: edgeX,
      y: grabY,
      animation: 'long-jump',
      arcHeight: Math.min(68, Math.max(26, Math.round((floorY - grabY) * 0.24 + 20))),
      facingLeft: jumpFacingLeft
    });
    if (grabY > topY + 4) {
      waypoints.push({
        x: edgeX,
        y: topY,
        animation: 'climbing',
        facingLeft: !chooseLeft
      });
    }
  } else {
    if (Math.abs(startX - edgeX) > 10) {
      waypoints.push({ x: edgeX, y: floorY, animation: 'walking' });
    }
    waypoints.push({
      x: edgeX,
      y: topY,
      animation: 'climbing',
      facingLeft: !chooseLeft
    });
  }

  if (Math.abs(sitX - edgeX) > 10) {
    waypoints.push({ x: sitX, y: topY, animation: 'walking' });
  }

  return {
    x: sitX,
    y: topY,
    mode: 'perch',
    cornerSide: chooseLeft ? 'left' : 'right',
    title: win.title,
    window: win,
    waypoints
  };
}

function computePerchForWindow(win, workArea, windowSize = WINDOW_SIZE, rng = Math.random) {
  if (!win || !workArea) return null;
  const minX = Math.max(workArea.x + 8, win.x + 24);
  const maxX = Math.min(workArea.x + workArea.width - windowSize.width - 8, win.x + win.width - windowSize.width - 24);
  if (maxX < minX) return null;

  const topEdgeY = win.y - (Number(win.frameTop) || 0);
  const rawY = topEdgeY - windowSize.height + 16;
  const y = Math.min(
    workArea.y + workArea.height - windowSize.height,
    Math.max(workArea.y, rawY)
  );
  const x = Math.round(minX + rng() * (maxX - minX));
  return { x, y, title: win.title, window: win };
}

/**
 * Excludes windows sitting underneath a higher-stacked fullscreen or maximized window.
 */
function filterObscuredWindows(windows = [], workArea) {
  return windows.filter((win, idx) => {
    const winOrder = Number.isFinite(win.stackOrder) ? win.stackOrder : idx;
    const cx = win.x + win.width / 2;
    const cy = win.y + win.height / 2;
    for (let j = 0; j < windows.length; j += 1) {
      const other = windows[j];
      if (other.id === win.id) continue;
      const otherOrder = Number.isFinite(other.stackOrder) ? other.stackOrder : j;
      if (otherOrder <= winOrder) continue;
      if (
        isWindowFullscreen(other, workArea)
        && cx >= other.x && cx <= other.x + other.width
        && cy >= other.y && cy <= other.y + other.height
      ) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Plans a box-to-box jump (or climb higher) from an elevated perch directly onto another window.
 */
function computeBoxJumpPlan(toWin, currentPos, workArea, windowSize = WINDOW_SIZE, rng = Math.random) {
  if (!toWin || !workArea || !currentPos) return null;
  const floorY = getFloorY(workArea, windowSize);

  if (isWindowFullscreen(toWin, workArea)) {
    const minScreenX = workArea.x + 4;
    const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);
    const useLeft = Math.abs(currentPos.x - minScreenX) <= Math.abs(currentPos.x - maxScreenX);
    const cornerX = useLeft ? minScreenX : maxScreenX;
    const cornerY = Math.min(floorY, Math.max(workArea.y + 16, toWin.y + 16));
    return {
      x: cornerX,
      y: cornerY,
      mode: 'corner',
      cornerSide: useLeft ? 'left' : 'right',
      title: toWin.title,
      window: toWin,
      waypoints: [
        {
          x: cornerX,
          y: cornerY,
          animation: 'long-jump',
          arcHeight: Math.min(76, Math.max(32, Math.round(Math.abs(currentPos.y - cornerY) * 0.25 + 28))),
          facingLeft: cornerX < currentPos.x
        }
      ]
    };
  }

  const perch = computePerchForWindow(toWin, workArea, windowSize, rng);
  if (!perch) return null;

  const { leftEdgeX, rightEdgeX } = getWindowEdgeColumns(toWin, workArea, windowSize);
  const chooseLeft = Math.abs(currentPos.x - leftEdgeX) <= Math.abs(currentPos.x - rightEdgeX);
  const edgeX = chooseLeft ? leftEdgeX : rightEdgeX;
  const toTopY = Math.min(floorY, perch.y);

  const minTopX = Math.max(workArea.x + 8, toWin.x + 16);
  const maxTopX = Math.min(workArea.x + workArea.width - windowSize.width - 8, toWin.x + toWin.width - windowSize.width - 16);
  const cornerInset = Math.round(18 + rng() * 44);
  const rawSitX = chooseLeft ? toWin.x + cornerInset : toWin.x + toWin.width - windowSize.width - cornerInset;
  const sitX = Math.min(maxTopX, Math.max(minTopX, rawSitX));

  const waypoints = [];
  if (toTopY < currentPos.y - 24) {
    // Target box is higher: long-jump to its side edge and climb higher.
    const grabY = Math.min(currentPos.y, Math.max(toTopY, toWin.y + Math.round(toWin.height * 0.35)));
    waypoints.push({
      x: edgeX,
      y: grabY,
      animation: 'long-jump',
      arcHeight: Math.min(78, Math.max(32, Math.round((currentPos.y - grabY) * 0.3 + 28))),
      facingLeft: edgeX < currentPos.x
    });
    if (grabY > toTopY + 4) {
      waypoints.push({
        x: edgeX,
        y: toTopY,
        animation: 'climbing',
        facingLeft: !chooseLeft
      });
    }
    if (Math.abs(sitX - edgeX) > 10) {
      waypoints.push({ x: sitX, y: toTopY, animation: 'walking' });
    }
  } else {
    // Adjacent or lower box: leap straight from box to box!
    waypoints.push({
      x: sitX,
      y: toTopY,
      animation: 'long-jump',
      arcHeight: Math.min(72, Math.max(34, Math.round(Math.abs(sitX - currentPos.x) * 0.14 + 30))),
      facingLeft: sitX < currentPos.x
    });
  }

  return {
    x: sitX,
    y: toTopY,
    mode: 'perch',
    cornerSide: chooseLeft ? 'left' : 'right',
    title: toWin.title,
    window: toWin,
    waypoints
  };
}

function pickWanderTarget({
  currentPos = { x: 0, y: 0 },
  windows = [],
  workArea,
  windowSize = WINDOW_SIZE,
  lastTargetTitle = '',
  perchedWin = null,
  forceClimb = false,
  rng = Math.random
}) {
  const floorY = getFloorY(workArea, windowSize);
  const isPerched = currentPos.y < floorY - 8;
  const visibleWindows = filterObscuredWindows(windows, workArea);

  if (isPerched) {
    const otherNormalBoxes = visibleWindows.filter((w) => (
      (!perchedWin || w.id !== perchedWin.id) && !isWindowFullscreen(w, workArea)
    ));
    const otherBoxes = otherNormalBoxes.length > 0
      ? otherNormalBoxes
      : visibleWindows.filter((w) => !perchedWin || w.id !== perchedWin.id);

    if (otherBoxes.length > 0 && (forceClimb || rng() < 0.72)) {
      const boxPlans = otherBoxes
        .map((w) => computeBoxJumpPlan(w, currentPos, workArea, windowSize, rng))
        .filter(Boolean);
      if (boxPlans.length > 0) {
        const higherPlans = boxPlans.filter((p) => p.y < currentPos.y - 20);
        const pool = higherPlans.length > 0 ? higherPlans : boxPlans;
        return pool[Math.floor(rng() * pool.length)];
      }
    }

    if (!forceClimb && rng() < 0.72) {
      const descend = buildEdgeDescendWaypoints(currentPos, perchedWin, workArea, windowSize);
      const endX = descend.length > 0 ? descend[descend.length - 1].x : currentPos.x;
      return {
        x: endX,
        y: floorY,
        mode: 'floor',
        title: '',
        window: null,
        waypoints: descend
      };
    }
  }

  const climbPlans = visibleWindows
    .map((win) => computeEdgeClimbPlan(win, currentPos, workArea, windowSize, rng, perchedWin))
    .filter(Boolean);

  const normalPlans = climbPlans.filter((p) => p.mode === 'perch');
  const cornerPlans = climbPlans.filter((p) => p.mode === 'corner');
  const climbChance = climbPlans.length > 0 ? 0.75 : 0;

  if (climbPlans.length > 0 && (forceClimb || rng() < climbChance)) {
    const activePlan = climbPlans.find((p) => p.window?.isActive);
    let primaryPool;
    if (activePlan?.mode === 'corner') {
      primaryPool = [activePlan];
    } else if (normalPlans.length > 0) {
      primaryPool = normalPlans;
    } else {
      primaryPool = cornerPlans;
    }

    const activeNormal = primaryPool.filter((p) => p.window?.isActive);
    const preferred = activeNormal.length > 0 ? activeNormal : primaryPool;
    const distinct = preferred.filter((p) => p.title !== lastTargetTitle);
    const pool = distinct.length > 0 ? distinct : preferred;
    return pool[Math.floor(rng() * pool.length)];
  }

  const minX = workArea.x + 12;
  const maxX = Math.max(minX, workArea.x + workArea.width - windowSize.width - 12);
  let targetX = Math.round(minX + rng() * (maxX - minX));
  if (Math.abs(targetX - currentPos.x) < 60 && maxX - minX > 120) {
    targetX = currentPos.x > (minX + maxX) / 2 ? minX + 20 : maxX - 20;
  }
  const descend = buildEdgeDescendWaypoints(currentPos, perchedWin, workArea, windowSize);
  const waypoints = [...descend, { x: targetX, y: floorY, animation: 'walking' }];
  return { x: targetX, y: floorY, mode: 'floor', title: '', window: null, waypoints };
}

/**
 * Checks whether a perched window is still visible and returns updated coordinates if it shifted.
 */
function evaluatePerchedWindow(perchedWin, currentWindows = [], workArea, petPos, windowSize = WINDOW_SIZE) {
  if (!perchedWin || !workArea) return { valid: false, reason: 'missing' };
  const live = currentWindows.find((w) => w.id === perchedWin.id);
  if (!live) return { valid: false, reason: 'closed' };

  if (isWindowFullscreen(live, workArea)) {
    const minScreenX = workArea.x + 4;
    const maxScreenX = Math.max(minScreenX, workArea.x + workArea.width - windowSize.width - 4);
    const onLeft = Math.abs((petPos?.x ?? minScreenX) - minScreenX) <= Math.abs((petPos?.x ?? minScreenX) - maxScreenX);
    const cornerX = onLeft ? minScreenX : maxScreenX;
    const cornerY = Math.min(getFloorY(workArea, windowSize), Math.max(workArea.y + 16, live.y + 16));
    return {
      valid: true,
      moved: Math.abs((petPos?.x ?? cornerX) - cornerX) > 2 || Math.abs((petPos?.y ?? cornerY) - cornerY) > 2,
      nextPos: { x: cornerX, y: cornerY },
      window: live
    };
  }

  const minX = Math.max(workArea.x + 8, live.x + 16);
  const maxX = Math.min(workArea.x + workArea.width - windowSize.width - 8, live.x + live.width - windowSize.width - 16);
  if (maxX < minX) return { valid: false, reason: 'too-narrow' };

  const dx = live.x - perchedWin.x;
  const dy = live.y - perchedWin.y;
  const shiftedX = Math.min(maxX, Math.max(minX, Math.round((petPos?.x ?? minX) + dx)));
  const topEdgeY = live.y - (Number(live.frameTop) || 0);
  const rawY = topEdgeY - windowSize.height + 16;
  const shiftedY = Math.min(getFloorY(workArea, windowSize), Math.max(workArea.y, rawY));

  return {
    valid: true,
    moved: Math.abs(dx) > 2 || Math.abs(dy) > 2,
    nextPos: { x: shiftedX, y: shiftedY },
    window: live
  };
}

function buildMovementWaypoints(from, to) {
  const dx = Math.abs(to.x - from.x);
  const dy = to.y - from.y;
  if (Math.abs(dy) <= 28 || dx <= 28) {
    return [{ x: to.x, y: to.y, animation: Math.abs(dy) > dx ? 'climbing' : 'walking' }];
  }
  if (dy < 0) {
    return [
      { x: to.x, y: from.y, animation: 'walking' },
      { x: to.x, y: to.y, animation: 'climbing' }
    ];
  }
  return [
    { x: from.x, y: to.y, animation: 'climbing' },
    { x: to.x, y: to.y, animation: 'walking' }
  ];
}

function computeCuteMenuPosition(petBounds, workArea, menuSize = { width: 224, height: 266 }) {
  const minX = workArea.x + 6;
  const maxX = Math.max(minX, workArea.x + workArea.width - menuSize.width - 6);
  const minY = workArea.y + 6;
  const maxY = Math.max(minY, workArea.y + workArea.height - menuSize.height - 6);

  const petCenterX = petBounds.x + petBounds.width / 2;
  const areaCenterX = workArea.x + workArea.width / 2;
  const preferLeft = petCenterX >= areaCenterX;

  const leftX = petBounds.x - menuSize.width - 6;
  const rightX = petBounds.x + petBounds.width + 6;
  let x;
  if (preferLeft) {
    x = leftX >= minX ? leftX : rightX;
  } else {
    x = rightX <= maxX ? rightX : leftX;
  }
  x = Math.min(maxX, Math.max(minX, Math.round(x)));

  const y = Math.min(maxY, Math.max(minY, Math.round(petBounds.y)));
  return { x, y };
}

module.exports = {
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
};
