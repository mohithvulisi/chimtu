const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, globalShortcut } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const { promisify } = require('util');
const {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  readJsonFile,
  writeJsonFile,
  normalizeSettings,
  isPositionVisible,
  parseWmctrlWindows,
  getFloorY,
  pickWanderTarget,
  evaluatePerchedWindow,
  buildMovementWaypoints,
  computeCuteMenuPosition
} = require('./lib/chimtu-core');

const execFileAsync = promisify(execFile);
const MENU_SIZE = { width: 224, height: 268 };

let petWindow;
let menuWindow;
let tray;
let wanderTimer;
let moveFrameTimer;
let perchWatchTimer;
let perchJumpTimer;
let perchCheckInFlight = false;
let perchedWindow = null;
let perchedCornerSide = null;
let boxHopChain = 0;
let dragOffset;
let petSleeping = false;
let suppressPositionSave = false;
let lastTargetTitle = '';
let positionSaveTimer;
let quitting = false;
let settings = { ...DEFAULT_SETTINGS };

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (petWindow.isMinimized()) petWindow.restore();
    petWindow.show();
    petWindow.focus();
  });
}

function userDataPath(name) {
  return path.join(app.getPath('userData'), name);
}

function positionFile() {
  return userDataPath('chimtu-position.json');
}

function settingsFile() {
  return userDataPath('chimtu-settings.json');
}

function loadSettings() {
  settings = normalizeSettings(readJsonFile(settingsFile(), DEFAULT_SETTINGS));
  return settings;
}

function updateSettings(patch = {}) {
  settings = normalizeSettings({ ...settings, ...patch });
  writeJsonFile(settingsFile(), settings);
  sendToPet('settings-updated', { settings });
  updateTrayMenu();

  if (!canWander()) {
    stopMovement('idle');
    clearTimeout(wanderTimer);
    wanderTimer = undefined;
  } else if (!wanderTimer && !moveFrameTimer) {
    scheduleNextWander(4500);
  }
  return settings;
}

function sendToPet(event, payload = {}) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet-action', { event, ...payload });
  }
}

function savedPosition() {
  const parsed = readJsonFile(positionFile(), null);
  return isPositionVisible(parsed, screen.getAllDisplays(), WINDOW_SIZE)
    ? { x: parsed.x, y: parsed.y }
    : undefined;
}

function saveCurrentPosition() {
  if (!petWindow || petWindow.isDestroyed() || suppressPositionSave) return;
  try {
    const [x, y] = petWindow.getPosition();
    writeJsonFile(positionFile(), { x, y });
  } catch (error) {
    console.error('Unable to save Chimtu position:', error.message);
  }
}

function savePositionSoon() {
  if (suppressPositionSave) return;
  clearTimeout(positionSaveTimer);
  positionSaveTimer = setTimeout(saveCurrentPosition, 250);
}

function canWander() {
  return Boolean(
    !quitting
    && petWindow
    && !petWindow.isDestroyed()
    && petWindow.isVisible()
    && settings.roamingEnabled
    && !petSleeping
    && !dragOffset
  );
}

const IGNORED_X11_WINDOW_TYPES = [
  '_NET_WM_WINDOW_TYPE_DESKTOP',
  '_NET_WM_WINDOW_TYPE_DOCK',
  '_NET_WM_WINDOW_TYPE_TOOLBAR',
  '_NET_WM_WINDOW_TYPE_MENU',
  '_NET_WM_WINDOW_TYPE_SPLASH',
  '_NET_WM_WINDOW_TYPE_NOTIFICATION'
];

async function getVisibleDesktopWindows() {
  if (process.platform !== 'linux') return [];
  if (process.env.XDG_SESSION_TYPE === 'wayland' && !process.env.DISPLAY) return [];

  const opts = { timeout: 1200, windowsHide: true };
  try {
    const [rootRes, listRes] = await Promise.allSettled([
      execFileAsync('xprop', ['-root', '_NET_CURRENT_DESKTOP', '_NET_ACTIVE_WINDOW'], opts),
      execFileAsync('wmctrl', ['-lG'], opts)
    ]);
    if (listRes.status !== 'fulfilled') return [];

    let currentDesktop = null;
    let activeWinNum = null;
    if (rootRes.status === 'fulfilled') {
      const deskMatch = rootRes.value.stdout.match(/_NET_CURRENT_DESKTOP[^=]*=\s*(\d+)/);
      if (deskMatch) currentDesktop = Number(deskMatch[1]);
      const activeMatch = rootRes.value.stdout.match(/_NET_ACTIVE_WINDOW[^=]*=\s*window id #\s*(0x[0-9a-f]+)/i);
      if (activeMatch) activeWinNum = Number.parseInt(activeMatch[1], 16);
    }

    const candidates = parseWmctrlWindows(listRes.value.stdout, currentDesktop).slice(-12);
    const checks = await Promise.all(candidates.map(async (win, idx) => {
      try {
        const { stdout } = await execFileAsync(
          'xprop',
          ['-id', win.id, '_NET_WM_STATE', '_NET_WM_WINDOW_TYPE', '_NET_FRAME_EXTENTS'],
          opts
        );
        if (stdout.includes('_NET_WM_STATE_HIDDEN')) return null;
        if (IGNORED_X11_WINDOW_TYPES.some((t) => stdout.includes(t))) return null;

        let frameTop = 0;
        const frameMatch = stdout.match(/_NET_FRAME_EXTENTS\([^)]+\)\s*=\s*\d+,\s*\d+,\s*(\d+),\s*\d+/);
        if (frameMatch) frameTop = Number(frameMatch[1]) || 0;

        return {
          ...win,
          stackOrder: idx,
          frameTop,
          isActive: activeWinNum !== null && Number.parseInt(win.id, 16) === activeWinNum,
          isFullscreen: stdout.includes('_NET_WM_STATE_FULLSCREEN'),
          isMaximized: stdout.includes('_NET_WM_STATE_MAXIMIZED_HORZ') && stdout.includes('_NET_WM_STATE_MAXIMIZED_VERT')
        };
      } catch {
        // Keep candidate if state query fails
      }
      return { ...win, stackOrder: idx };
    }));
    return checks.filter(Boolean);
  } catch {
    return [];
  }
}

function stopPerchWatcher() {
  clearInterval(perchWatchTimer);
  perchWatchTimer = undefined;
  clearTimeout(perchJumpTimer);
  perchJumpTimer = undefined;
  perchCheckInFlight = false;
  perchedWindow = null;
  perchedCornerSide = null;
}

function startPerchWatcher(win, cornerSide = null) {
  stopPerchWatcher();
  if (!win || process.platform !== 'linux') return;
  perchedWindow = win;
  perchedCornerSide = cornerSide;
  perchWatchTimer = setInterval(() => {
    void checkPerchedWindow();
  }, 120);
}

async function getSinglePerchedWindow(winId) {
  if (process.platform !== 'linux' || !winId) return [];
  const opts = { timeout: 600, windowsHide: true };
  try {
    const [listRes, propRes] = await Promise.all([
      execFileAsync('wmctrl', ['-lG'], opts),
      execFileAsync('xprop', ['-id', winId, '_NET_WM_STATE', '_NET_FRAME_EXTENTS'], opts)
    ]);
    if (propRes.stdout.includes('_NET_WM_STATE_HIDDEN')) return [];
    const parsed = parseWmctrlWindows(listRes.stdout, null);
    const match = parsed.find((w) => w.id === winId);
    if (!match) return [];

    let frameTop = 0;
    const frameMatch = propRes.stdout.match(/_NET_FRAME_EXTENTS\([^)]+\)\s*=\s*\d+,\s*\d+,\s*(\d+),\s*\d+/);
    if (frameMatch) frameTop = Number(frameMatch[1]) || 0;

    return [{
      ...match,
      frameTop,
      isFullscreen: propRes.stdout.includes('_NET_WM_STATE_FULLSCREEN'),
      isMaximized: propRes.stdout.includes('_NET_WM_STATE_MAXIMIZED_HORZ') && propRes.stdout.includes('_NET_WM_STATE_MAXIMIZED_VERT')
    }];
  } catch {
    return [];
  }
}

function jumpOffPerch() {
  perchJumpTimer = undefined;
  if (!petWindow || petWindow.isDestroyed() || dragOffset || petSleeping) return;

  const [curX] = petWindow.getPosition();
  const display = screen.getDisplayNearestPoint({ x: curX, y: 0 });
  const win = perchedWindow;
  let jumpDirection = 0;
  if (perchedCornerSide === 'left') {
    jumpDirection = 1;
  } else if (perchedCornerSide === 'right') {
    jumpDirection = -1;
  } else if (win) {
    const midWinX = win.x + win.width / 2;
    jumpDirection = curX + WINDOW_SIZE.width / 2 >= midWinX ? 1 : -1;
  } else {
    jumpDirection = curX < display.workArea.x + display.workArea.width / 2 ? 1 : -1;
  }
  stopPerchWatcher();
  startGravityFall({ withThud: true, jumpOff: true, jumpDirection });
}

function schedulePerchJumpOff(delayMs = 6000) {
  clearTimeout(perchJumpTimer);
  perchJumpTimer = setTimeout(() => {
    void handlePerchTimeout();
  }, delayMs);
}

async function handlePerchTimeout() {
  perchJumpTimer = undefined;
  if (!petWindow || petWindow.isDestroyed() || dragOffset || petSleeping || !canWander()) return;

  if (boxHopChain < 2 && perchedWindow) {
    const windows = await getVisibleDesktopWindows();
    const others = windows.filter((w) => w.id !== perchedWindow.id);
    if (others.length > 0) {
      boxHopChain += 1;
      await startWanderStep({ force: true });
      return;
    }
  }

  boxHopChain = 0;
  jumpOffPerch();
}

async function checkPerchedWindow() {
  if (perchCheckInFlight || !perchedWindow || moveFrameTimer || dragOffset || petSleeping || !petWindow || petWindow.isDestroyed()) return;
  perchCheckInFlight = true;
  try {
    const targetId = perchedWindow.id;
    const windows = await getSinglePerchedWindow(targetId);
    if (!perchedWindow || perchedWindow.id !== targetId || moveFrameTimer || dragOffset || petSleeping || !petWindow || petWindow.isDestroyed()) return;

    const [curX, curY] = petWindow.getPosition();
    const display = screen.getDisplayNearestPoint({ x: curX, y: curY });
    const check = evaluatePerchedWindow(perchedWindow, windows, display.workArea, { x: curX, y: curY }, WINDOW_SIZE);

    if (check.valid) {
      if (check.moved) {
        const jumpDelta = Math.hypot(check.nextPos.x - curX, check.nextPos.y - curY);
        if (jumpDelta > 120) {
          stopPerchWatcher();
          startGravityFall({ withThud: true });
          return;
        }
        petWindow.setPosition(check.nextPos.x, check.nextPos.y);
      }
      perchedWindow = check.window;
      return;
    }

    stopPerchWatcher();
    startGravityFall({ withThud: true });
  } finally {
    perchCheckInFlight = false;
  }
}

function startGravityFall({ withThud = true, jumpOff = false, jumpDirection = 0 } = {}) {
  stopMovement(null);
  stopPerchWatcher();
  if (!petWindow || petWindow.isDestroyed()) return;

  const [startX, startY] = petWindow.getPosition();
  const display = screen.getDisplayNearestPoint({ x: startX, y: startY });
  const floorY = getFloorY(display.workArea, WINDOW_SIZE);
  const minX = display.workArea.x + 4;
  const maxX = Math.max(minX, display.workArea.x + display.workArea.width - WINDOW_SIZE.width - 4);
  let curX = Math.min(maxX, Math.max(minX, startX));
  const fallDistance = floorY - startY;

  if (fallDistance <= 6 && !jumpOff) {
    if (startY !== floorY || startX !== curX) {
      petWindow.setPosition(Math.round(curX), Math.round(floorY));
      savePositionSoon();
    }
    sendToPet('motion-state', { state: petSleeping ? 'sleeping' : 'idle' });
    return;
  }

  let curY = startY;
  let velocityY = jumpOff ? -7.8 : 1.5;
  const velocityX = jumpOff ? jumpDirection * 2.4 : 0;
  let fallingPhase = !jumpOff;
  suppressPositionSave = true;
  sendToPet('motion-state', {
    state: jumpOff ? 'jumping' : 'dropping',
    facingLeft: jumpOff && jumpDirection !== 0 ? jumpDirection < 0 : undefined
  });

  moveFrameTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed() || dragOffset) {
      stopMovement('idle');
      return;
    }

    velocityY = Math.min(28, velocityY + 2.0);
    curY += velocityY;
    if (velocityX !== 0) {
      curX = Math.min(maxX, Math.max(minX, curX + velocityX));
    }

    if (!fallingPhase && velocityY >= 0) {
      fallingPhase = true;
      sendToPet('motion-state', { state: 'dropping' });
    }

    if (curY >= floorY) {
      petWindow.setPosition(Math.round(curX), Math.round(floorY));
      stopMovement(null);
      savePositionSoon();
      if (withThud) {
        sendToPet('ground-thud', {
          distance: Math.round(Math.max(0, fallDistance)),
          heavy: fallDistance >= 45 || jumpOff,
          sleeping: petSleeping
        });
      } else {
        sendToPet('motion-state', { state: petSleeping ? 'sleeping' : 'idle' });
      }
      scheduleNextWander(12000);
      return;
    }

    petWindow.setPosition(Math.round(curX), Math.round(curY));
  }, 25);
}

function performPerchArrivalJump({ perchX, perchY, arrivalState, facingLeft, targetWindow, cornerSide }) {
  stopMovement(null);
  if (!petWindow || petWindow.isDestroyed()) return;

  const display = screen.getDisplayNearestPoint({ x: perchX, y: perchY });
  const minY = display.workArea.y;
  let curY = perchY;
  let velocityY = -5.6;
  suppressPositionSave = true;
  sendToPet('motion-state', { state: 'jumping', facingLeft });

  moveFrameTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed() || dragOffset || petSleeping) {
      stopMovement('idle');
      return;
    }

    velocityY += 1.4;
    curY = Math.max(minY, curY + velocityY);

    if (curY >= perchY && velocityY > 0) {
      petWindow.setPosition(Math.round(perchX), Math.round(perchY));
      stopMovement(null);
      sendToPet('motion-state', { state: arrivalState, facingLeft });
      savePositionSoon();
      if (targetWindow) {
        startPerchWatcher(targetWindow, cornerSide);
        schedulePerchJumpOff(5000);
      }
      scheduleNextWander(18000);
      return;
    }

    petWindow.setPosition(Math.round(perchX), Math.round(curY));
  }, 25);
}

function stopMovement(endState = 'idle') {
  clearInterval(moveFrameTimer);
  moveFrameTimer = undefined;
  suppressPositionSave = false;
  if (endState) {
    sendToPet('motion-state', { state: endState });
  }
}

function animateAlongWaypoints(waypoints, targetMode, targetTitle, targetWindow = null, cornerSide = null) {
  stopMovement(null);
  stopPerchWatcher();
  if (!petWindow || petWindow.isDestroyed() || waypoints.length === 0) return;

  let legIdx = 0;
  const [startX, startY] = petWindow.getPosition();
  let curX = startX;
  let curY = startY;
  let legStartX = startX;
  let legStartY = startY;
  let jumpProgress = 0;
  let jumpSwitchedToGrab = false;
  suppressPositionSave = true;

  const beginLeg = () => {
    const leg = waypoints[legIdx];
    legStartX = curX;
    legStartY = curY;
    jumpProgress = 0;
    jumpSwitchedToGrab = false;
    const facingLeft = typeof leg.facingLeft === 'boolean' ? leg.facingLeft : leg.x < curX;
    if (leg.animation === 'long-jump') {
      sendToPet('high-jump-launch', { facingLeft, high: (leg.arcHeight || 0) >= 34 });
      return;
    }
    sendToPet('motion-state', { state: leg.animation, facingLeft });
  };

  beginLeg();

  moveFrameTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed() || dragOffset || petSleeping) {
      stopMovement('idle');
      return;
    }

    const leg = waypoints[legIdx];
    if (leg.animation === 'long-jump') {
      const totalDist = Math.max(1, Math.hypot(leg.x - legStartX, leg.y - legStartY));
      const stepT = 7.4 / totalDist;
      jumpProgress = Math.min(1, jumpProgress + stepT);
      const display = screen.getDisplayNearestPoint({ x: Math.round(curX), y: Math.round(curY) });
      const arc = 4 * (leg.arcHeight || 36) * jumpProgress * (1 - jumpProgress);
      curX = legStartX + (leg.x - legStartX) * jumpProgress;
      curY = Math.max(display.workArea.y, legStartY + (leg.y - legStartY) * jumpProgress - arc);
      petWindow.setPosition(Math.round(curX), Math.round(curY));

      if (!jumpSwitchedToGrab && jumpProgress >= 0.85) {
        jumpSwitchedToGrab = true;
        sendToPet('motion-state', {
          state: 'climbing',
          facingLeft: typeof leg.facingLeft === 'boolean' ? leg.facingLeft : leg.x < legStartX
        });
      }

      if (jumpProgress >= 1) {
        curX = leg.x;
        curY = leg.y;
        petWindow.setPosition(Math.round(curX), Math.round(curY));
        legIdx += 1;
        if (legIdx >= waypoints.length) {
          lastTargetTitle = targetTitle || '';
          const isPerched = targetMode === 'perch' || targetMode === 'corner';
          const arrivalState = targetMode === 'corner' ? 'corner-cling' : 'sitting';
          if (isPerched) {
            performPerchArrivalJump({
              perchX: curX,
              perchY: curY,
              arrivalState,
              facingLeft: targetMode === 'corner' ? cornerSide === 'left' : undefined,
              targetWindow,
              cornerSide
            });
            return;
          }
        }
        beginLeg();
      }
      return;
    }

    const dx = leg.x - curX;
    const dy = leg.y - curY;
    const dist = Math.hypot(dx, dy);
    const stepPx = leg.animation === 'dropping' ? 6.5 : leg.animation === 'climbing' ? 3.8 : 4.5;

    if (dist <= stepPx) {
      curX = leg.x;
      curY = leg.y;
      petWindow.setPosition(Math.round(curX), Math.round(curY));
      legIdx += 1;
      if (legIdx >= waypoints.length) {
        lastTargetTitle = targetTitle || '';
        const roll = Math.random();
        const isPerched = targetMode === 'perch' || targetMode === 'corner';
        const arrivalState = targetMode === 'corner'
          ? 'corner-cling'
          : targetMode === 'perch'
            ? 'sitting'
            : (roll < 0.2 ? 'working-out' : roll < 0.4 ? 'flexing' : roll < 0.56 ? 'pushups' : roll < 0.7 ? 'shadowbox' : 'idle');

        if (isPerched) {
          performPerchArrivalJump({
            perchX: curX,
            perchY: curY,
            arrivalState,
            facingLeft: targetMode === 'corner' ? cornerSide === 'left' : undefined,
            targetWindow,
            cornerSide
          });
          return;
        }

        boxHopChain = 0;
        stopMovement(null);
        sendToPet('motion-state', { state: arrivalState });
        savePositionSoon();
        if (['flexing', 'working-out', 'pushups', 'shadowbox'].includes(arrivalState)) {
          setTimeout(() => {
            if (!moveFrameTimer && !petSleeping && !dragOffset) {
              sendToPet('motion-state', { state: 'idle' });
            }
          }, 3400);
        }
        scheduleNextWander();
        return;
      }
      beginLeg();
      return;
    }

    curX += (dx / dist) * stepPx;
    curY += (dy / dist) * stepPx;
    petWindow.setPosition(Math.round(curX), Math.round(curY));
  }, 33);
}

async function startWanderStep({ force = false } = {}) {
  if (!force && !canWander()) {
    if (settings.roamingEnabled) scheduleNextWander();
    return;
  }
  if (!petWindow || petWindow.isDestroyed()) return;

  const [x, y] = petWindow.getPosition();
  const display = screen.getDisplayNearestPoint({ x, y });
  const windows = await getVisibleDesktopWindows();
  if (!force && !canWander()) return;

  const target = pickWanderTarget({
    currentPos: { x, y },
    windows,
    workArea: display.workArea,
    windowSize: WINDOW_SIZE,
    lastTargetTitle,
    perchedWin: perchedWindow,
    forceClimb: force
  });
  const waypoints = Array.isArray(target.waypoints) && target.waypoints.length > 0
    ? target.waypoints
    : buildMovementWaypoints({ x, y }, target);
  animateAlongWaypoints(waypoints, target.mode, target.title, target.window || null, target.cornerSide || null);
}

function scheduleNextWander(delayMs = 7000 + Math.floor(Math.random() * 6000)) {
  clearTimeout(wanderTimer);
  if (!settings.roamingEnabled || quitting) return;
  wanderTimer = setTimeout(() => {
    wanderTimer = undefined;
    void startWanderStep();
  }, delayMs);
}

function togglePetVisibility() {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (petWindow.isVisible()) {
    stopMovement('idle');
    petWindow.hide();
  } else {
    petWindow.show();
    petWindow.focus();
    scheduleNextWander(8000);
  }
  updateTrayMenu();
}

function summonChimtu() {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (petWindow.isMinimized()) petWindow.restore();
  if (!petWindow.isVisible()) petWindow.show();
  petWindow.setAlwaysOnTop(true);
  petWindow.moveTop();
  petWindow.focus();
  petSleeping = false;
  sendToPet('summon', {});
  updateTrayMenu();
}

function buildActionMenuTemplate() {
  const items = [
    {
      label: 'Climb to another tab/window',
      click: () => {
        petSleeping = false;
        if (petWindow && !petWindow.isDestroyed()) petWindow.show();
        void startWanderStep({ force: true });
      }
    },
    {
      label: 'Actions',
      submenu: [
        { label: 'Pump dumbbell curls', click: () => { petSleeping = false; stopMovement(null); sendToPet('workout', {}); } },
        { label: 'Double-bicep flex', click: () => { petSleeping = false; stopMovement(null); sendToPet('flex', {}); } },
        { label: 'Pump push-ups', click: () => { petSleeping = false; stopMovement(null); sendToPet('pushups', {}); } },
        { label: 'Shadowbox combo', click: () => { petSleeping = false; stopMovement(null); sendToPet('shadowbox', {}); } },
        { type: 'separator' },
        { label: 'Overhead stretch', click: () => { petSleeping = false; stopMovement(null); sendToPet('stretch', {}); } },
        { label: 'Water bottle sip', click: () => { petSleeping = false; stopMovement(null); sendToPet('hydrate-anim', {}); } }
      ]
    },
    { type: 'separator' },
    {
      label: 'Let Chimtu wander',
      type: 'checkbox',
      checked: settings.roamingEnabled,
      click: () => updateSettings({ roamingEnabled: !settings.roamingEnabled })
    },
    {
      label: 'Sound effects',
      type: 'checkbox',
      checked: settings.soundEnabled,
      click: () => updateSettings({ soundEnabled: !settings.soundEnabled })
    },
    {
      label: 'Pep-talks',
      type: 'checkbox',
      checked: settings.pepTalksEnabled,
      click: () => updateSettings({ pepTalksEnabled: !settings.pepTalksEnabled })
    },
    { type: 'separator' },
    petSleeping
      ? {
          label: 'Wake Chimtu',
          click: () => {
            petSleeping = false;
            sendToPet('wake', {});
            scheduleNextWander(9000);
            updateTrayMenu();
          }
        }
      : {
          label: 'Make him sleep',
          click: () => {
            petSleeping = true;
            stopMovement(null);
            sendToPet('sleep', {});
            updateTrayMenu();
          }
        }
  ];

  if (petWindow && !petWindow.isDestroyed()) {
    items.push(
      { label: 'Summon Chimtu', accelerator: 'CommandOrControl+Shift+C', click: summonChimtu },
      {
        label: petWindow.isVisible() ? 'Hide Chimtu' : 'Show Chimtu',
        click: togglePetVisibility
      }
    );
  }

  items.push(
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  );

  return items;
}

function petMenu() {
  return Menu.buildFromTemplate(buildActionMenuTemplate());
}

function updateTrayMenu() {
  if (tray) {
    tray.setContextMenu(Menu.buildFromTemplate(buildActionMenuTemplate()));
  }
  pushMenuState();
}

function getMenuState() {
  return { settings, sleeping: petSleeping };
}

function pushMenuState() {
  if (menuWindow && !menuWindow.isDestroyed()) {
    menuWindow.webContents.send('menu-state', getMenuState());
  }
}

function closeCuteMenu() {
  if (menuWindow && !menuWindow.isDestroyed() && menuWindow.isVisible()) {
    menuWindow.hide();
  }
}

function openCuteMenu() {
  if (!petWindow || petWindow.isDestroyed()) return;
  const petBounds = petWindow.getBounds();
  const display = screen.getDisplayNearestPoint({ x: petBounds.x, y: petBounds.y });
  const pos = computeCuteMenuPosition(petBounds, display.workArea, MENU_SIZE);

  if (menuWindow && !menuWindow.isDestroyed()) {
    if (menuWindow.isVisible()) {
      menuWindow.hide();
      return;
    }
    menuWindow.setPosition(pos.x, pos.y);
    menuWindow.show();
    menuWindow.focus();
    pushMenuState();
    return;
  }

  menuWindow = new BrowserWindow({
    width: MENU_SIZE.width,
    height: MENU_SIZE.height,
    x: pos.x,
    y: pos.y,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    title: 'Chimtu Menu',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  menuWindow.setMenuBarVisibility(false);
  configureWebSecurity(menuWindow);
  menuWindow.loadFile('menu.html');
  menuWindow.webContents.once('did-finish-load', () => {
    pushMenuState();
  });
  menuWindow.on('blur', () => {
    closeCuteMenu();
  });
  menuWindow.on('closed', () => {
    menuWindow = null;
  });
}

function createTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const paint = (x, y, r, g, b, a = 255) => {
    const idx = (y * size + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  };
  const rect = (x0, y0, w, h, r, g, b) => {
    for (let y = y0; y < y0 + h; y += 1) {
      for (let x = x0; x < x0 + w; x += 1) paint(x, y, r, g, b);
    }
  };
  rect(3, 1, 10, 3, 42, 32, 32);
  rect(2, 3, 12, 8, 239, 177, 125);
  rect(2, 4, 12, 1, 201, 74, 74);
  rect(4, 6, 2, 2, 36, 38, 43);
  rect(10, 6, 2, 2, 36, 38, 43);
  rect(6, 9, 4, 1, 36, 38, 43);
  rect(2, 11, 12, 4, 17, 19, 23);
  rect(5, 11, 6, 2, 223, 149, 96);
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Chimtu — Desktop Pet');
  tray.on('click', togglePetVisibility);
  updateTrayMenu();
}

function configureWebSecurity(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
}

function createWindow() {
  const position = savedPosition();
  petWindow = new BrowserWindow({
    width: WINDOW_SIZE.width,
    height: WINDOW_SIZE.height,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    ...(position || {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  petWindow.setMenuBarVisibility(false);
  configureWebSecurity(petWindow);
  petWindow.loadFile('index.html');
  petWindow.webContents.on('did-finish-load', () => {
    sendToPet('settings-updated', { settings });
    startGravityFall({ withThud: false });
  });
  petWindow.webContents.on('context-menu', (event) => {
    event.preventDefault();
    openCuteMenu();
  });
  petWindow.on('moved', savePositionSoon);
  petWindow.on('show', updateTrayMenu);
  petWindow.on('hide', () => {
    closeCuteMenu();
    updateTrayMenu();
  });
}

ipcMain.handle('get-settings', () => settings);
ipcMain.handle('get-menu-state', () => getMenuState());
ipcMain.handle('open-pet-menu', () => openCuteMenu());
ipcMain.on('close-cute-menu', () => closeCuteMenu());

const ALLOWED_MENU_ACTIONS = new Set(['workout', 'flex', 'pushups', 'shadowbox', 'stretch', 'hydrate-anim']);
const ALLOWED_MENU_TOGGLES = new Set(['roamingEnabled', 'soundEnabled', 'pepTalksEnabled']);

ipcMain.handle('menu-command', (_event, { command, payload } = {}) => {
  if (command === 'action' && ALLOWED_MENU_ACTIONS.has(payload)) {
    petSleeping = false;
    stopMovement(null);
    sendToPet(payload, {});
    updateTrayMenu();
  } else if (command === 'climb') {
    closeCuteMenu();
    petSleeping = false;
    if (petWindow && !petWindow.isDestroyed()) petWindow.show();
    void startWanderStep({ force: true });
    updateTrayMenu();
  } else if (command === 'toggle-setting' && ALLOWED_MENU_TOGGLES.has(payload)) {
    updateSettings({ [payload]: !settings[payload] });
  } else if (command === 'toggle-sleep') {
    petSleeping = !petSleeping;
    if (petSleeping) {
      stopMovement(null);
      sendToPet('sleep', {});
    } else {
      sendToPet('wake', {});
      scheduleNextWander(9000);
    }
    updateTrayMenu();
    closeCuteMenu();
  } else if (command === 'hide') {
    closeCuteMenu();
    if (petWindow && !petWindow.isDestroyed() && petWindow.isVisible()) {
      stopMovement('idle');
      petWindow.hide();
    }
    updateTrayMenu();
  } else if (command === 'quit') {
    app.quit();
  }
  return getMenuState();
});

ipcMain.on('begin-pet-drag', (_event, offset) => {
  closeCuteMenu();
  stopMovement('idle');
  stopPerchWatcher();
  clearTimeout(wanderTimer);
  wanderTimer = undefined;
  const x = Number(offset?.x);
  const y = Number(offset?.y);
  dragOffset = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
});
ipcMain.on('move-pet', () => {
  if (!dragOffset || !petWindow || petWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  petWindow.setPosition(Math.round(cursor.x - dragOffset.x), Math.round(cursor.y - dragOffset.y));
});
ipcMain.on('end-pet-drag', () => {
  dragOffset = undefined;
  startGravityFall({ withThud: true });
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  loadSettings();
  createWindow();
  createTray();
  scheduleNextWander(3500);

  const registered = globalShortcut.register('CommandOrControl+Shift+C', summonChimtu);
  if (!registered) {
    console.warn('Could not register global shortcut CommandOrControl+Shift+C');
  }
});

app.on('window-all-closed', (event) => {
  if (!quitting) event.preventDefault();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  quitting = true;
  stopPerchWatcher();
  clearTimeout(wanderTimer);
  clearInterval(moveFrameTimer);
  clearTimeout(positionSaveTimer);
  saveCurrentPosition();
});
