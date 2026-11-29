const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const { promisify } = require('util');
const {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  readJsonFile,
  writeJsonFile,
  normalizeSettings,
  recordCompletedSession,
  computeDailyStats,
  isPositionVisible,
  validateWebhookUrl,
  buildFocusStatus,
  loadLocalIdeas,
  saveLocalIdea,
  markIdeasSynced,
  deleteLocalIdea,
  parseWmctrlWindows,
  pickWanderTarget,
  buildMovementWaypoints
} = require('./lib/chimtu-core');

const execFileAsync = promisify(execFile);

let petWindow;
let dashboardWindow;
let tray;
let activeTimer;
let timerState = null;
let stretchTimer;
let hydrationTimer;
let wanderTimer;
let moveFrameTimer;
let dragOffset;
let petSleeping = false;
let pitchOpen = false;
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

function ideasFile() {
  return userDataPath('chimtu-ideas.json');
}

function statsFile() {
  return userDataPath('chimtu-stats.json');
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
  pushDashboardUpdate();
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

function getDashboardSnapshot() {
  const rawStats = readJsonFile(statsFile(), { days: {} });
  return {
    stats: computeDailyStats(rawStats, settings.dailyGoalSessions),
    ideas: loadLocalIdeas(ideasFile()).slice().reverse(),
    settings,
    focus: buildFocusStatus(timerState),
    cloudConfigured: Boolean(process.env.UIPATH_FLOW_WEBHOOK_URL && process.env.UIPATH_FLOW_API_KEY)
  };
}

function pushDashboardUpdate() {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send('dashboard-updated', getDashboardSnapshot());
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
  const inActiveFocus = Boolean(timerState && timerState.kind === 'focus' && timerState.pausedRemainingMs == null);
  return Boolean(
    !quitting
    && petWindow
    && !petWindow.isDestroyed()
    && petWindow.isVisible()
    && settings.roamingEnabled
    && !petSleeping
    && !settings.dnd
    && !dragOffset
    && !pitchOpen
    && !inActiveFocus
  );
}

async function getVisibleDesktopWindows() {
  if (process.platform !== 'linux') return [];
  if (process.env.XDG_SESSION_TYPE === 'wayland' && !process.env.DISPLAY) return [];

  const opts = { timeout: 1200, windowsHide: true };
  try {
    const [deskRes, listRes] = await Promise.allSettled([
      execFileAsync('xprop', ['-root', '_NET_CURRENT_DESKTOP'], opts),
      execFileAsync('wmctrl', ['-lG'], opts)
    ]);
    if (listRes.status !== 'fulfilled') return [];

    let currentDesktop = null;
    if (deskRes.status === 'fulfilled') {
      const m = deskRes.value.stdout.match(/=\s*(\d+)/);
      if (m) currentDesktop = Number(m[1]);
    }

    const candidates = parseWmctrlWindows(listRes.value.stdout, currentDesktop).slice(0, 10);
    const checks = await Promise.all(candidates.map(async (win) => {
      try {
        const { stdout } = await execFileAsync('xprop', ['-id', win.id, '_NET_WM_STATE'], opts);
        if (stdout.includes('_NET_WM_STATE_HIDDEN')) return null;
      } catch {
        // Keep candidate if state query fails
      }
      return win;
    }));
    return checks.filter(Boolean);
  } catch {
    return [];
  }
}

function stopMovement(endState = 'idle') {
  clearInterval(moveFrameTimer);
  moveFrameTimer = undefined;
  suppressPositionSave = false;
  if (endState) {
    sendToPet('motion-state', { state: endState });
  }
}

function animateAlongWaypoints(waypoints, targetMode, targetTitle) {
  stopMovement(null);
  if (!petWindow || petWindow.isDestroyed() || waypoints.length === 0) return;

  let legIdx = 0;
  const [startX, startY] = petWindow.getPosition();
  let curX = startX;
  let curY = startY;
  suppressPositionSave = true;

  const beginLeg = () => {
    const leg = waypoints[legIdx];
    const facingLeft = leg.x < curX;
    sendToPet('motion-state', { state: leg.animation, facingLeft });
  };

  beginLeg();

  moveFrameTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed() || dragOffset || petSleeping) {
      stopMovement('idle');
      return;
    }

    const leg = waypoints[legIdx];
    const dx = leg.x - curX;
    const dy = leg.y - curY;
    const dist = Math.hypot(dx, dy);
    const stepPx = leg.animation === 'climbing' ? 3.8 : 4.5;

    if (dist <= stepPx) {
      curX = leg.x;
      curY = leg.y;
      petWindow.setPosition(Math.round(curX), Math.round(curY));
      legIdx += 1;
      if (legIdx >= waypoints.length) {
        lastTargetTitle = targetTitle || '';
        const roll = Math.random();
        const arrivalState = targetMode === 'perch'
          ? 'sitting'
          : (roll < 0.25 ? 'working-out' : roll < 0.5 ? 'flexing' : 'idle');
        stopMovement(arrivalState);
        if (arrivalState === 'flexing' || arrivalState === 'working-out') {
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
    lastTargetTitle
  });
  const waypoints = buildMovementWaypoints({ x, y }, target);
  animateAlongWaypoints(waypoints, target.mode, target.title);
}

function scheduleNextWander(delayMs = 16000 + Math.floor(Math.random() * 16000)) {
  clearTimeout(wanderTimer);
  if (!settings.roamingEnabled || quitting) return;
  wanderTimer = setTimeout(() => {
    wanderTimer = undefined;
    void startWanderStep();
  }, delayMs);
}

function clearActiveTimer() {
  clearTimeout(activeTimer);
  activeTimer = undefined;
  timerState = null;
}

function scheduleTimerCompletion(remainingMs, kind, minutes) {
  clearTimeout(activeTimer);
  activeTimer = setTimeout(() => {
    clearActiveTimer();
    if (kind === 'focus') {
      const nextStats = recordCompletedSession(readJsonFile(statsFile(), { days: {} }), minutes);
      writeJsonFile(statsFile(), nextStats);
    }
    sendToPet('timer-complete', { kind, minutes, soundEnabled: settings.soundEnabled });
    pushDashboardUpdate();
    updateTrayMenu();
    scheduleNextWander(8000);

    if (kind === 'focus') {
      void relayToUiPath('focus-complete', { minutes }).then((syncResult) => {
        if (!settings.dnd) {
          sendToPet('cloud-status', { message: syncResult.message });
        }
      });
    }
  }, remainingMs);
}

function startTimer(minutes = 25, kind = 'focus') {
  const validMinutes = Math.min(180, Math.max(1, Math.round(Number(minutes) || 25)));
  const normalizedKind = kind === 'break' ? 'break' : 'focus';
  const totalMs = validMinutes * 60 * 1000;

  clearActiveTimer();
  petSleeping = false;
  if (normalizedKind === 'focus') {
    stopMovement('idle');
    clearTimeout(wanderTimer);
    wanderTimer = undefined;
  }

  timerState = {
    kind: normalizedKind,
    minutes: validMinutes,
    totalMs,
    endAt: Date.now() + totalMs,
    pausedRemainingMs: null
  };

  scheduleTimerCompletion(totalMs, normalizedKind, validMinutes);
  sendToPet('timer-start', { kind: normalizedKind, minutes: validMinutes });
  pushDashboardUpdate();
  updateTrayMenu();
  return buildFocusStatus(timerState);
}

function pauseTimer() {
  if (!timerState || timerState.pausedRemainingMs != null) return buildFocusStatus(timerState);
  clearTimeout(activeTimer);
  activeTimer = undefined;
  timerState = {
    ...timerState,
    pausedRemainingMs: Math.max(1000, timerState.endAt - Date.now())
  };
  sendToPet('timer-paused', { kind: timerState.kind });
  pushDashboardUpdate();
  updateTrayMenu();
  return buildFocusStatus(timerState);
}

function resumeTimer() {
  if (!timerState || timerState.pausedRemainingMs == null) return buildFocusStatus(timerState);
  const remainingMs = Math.max(1000, timerState.pausedRemainingMs);
  timerState = {
    ...timerState,
    endAt: Date.now() + remainingMs,
    pausedRemainingMs: null
  };
  if (timerState.kind === 'focus') {
    stopMovement('idle');
  }
  scheduleTimerCompletion(remainingMs, timerState.kind, timerState.minutes);
  sendToPet('timer-resumed', { kind: timerState.kind });
  pushDashboardUpdate();
  updateTrayMenu();
  return buildFocusStatus(timerState);
}

function cancelTimer() {
  if (!timerState) return false;
  clearActiveTimer();
  sendToPet('timer-cancelled', {});
  pushDashboardUpdate();
  updateTrayMenu();
  scheduleNextWander(10000);
  return true;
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

function startWellnessCues() {
  stretchTimer = setInterval(() => {
    if (!petSleeping && !settings.dnd && settings.wellnessReminders) {
      sendToPet('stretch', {});
    }
  }, 45 * 60 * 1000);
  hydrationTimer = setInterval(() => {
    if (!petSleeping && !settings.dnd && settings.wellnessReminders) {
      sendToPet('hydrate', {});
    }
  }, 60 * 60 * 1000);
}

async function relayToUiPath(event, payload) {
  const endpoint = process.env.UIPATH_FLOW_WEBHOOK_URL;
  const apiKey = process.env.UIPATH_FLOW_API_KEY;
  if (!endpoint || !apiKey) {
    return {
      configured: false,
      synced: false,
      message: 'Cloud sync is ready when UIPATH_FLOW_WEBHOOK_URL and UIPATH_FLOW_API_KEY are set.'
    };
  }

  const controller = new AbortController();
  const requestTimeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = validateWebhookUrl(endpoint);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chimtu-key': apiKey },
      body: JSON.stringify({ event, occurredAt: new Date().toISOString(), payload }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Flow returned ${response.status}`);
    return {
      configured: true,
      synced: true,
      message: 'Synced with your UiPath cloud brain.'
    };
  } catch (error) {
    console.error('UiPath Flow sync failed:', error.message);
    return {
      configured: true,
      synced: false,
      message: 'Cloud sync failed. Your pet is still working locally.'
    };
  } finally {
    clearTimeout(requestTimeout);
  }
}

function buildActionMenuTemplate() {
  const status = buildFocusStatus(timerState);
  const items = [];

  if (!status.active) {
    items.push(
      { label: 'Start 25 min focus', click: () => startTimer(25, 'focus') },
      { label: 'Start 50 min deep work', click: () => startTimer(50, 'focus') },
      { label: 'Start 5 min break', click: () => startTimer(5, 'break') }
    );
  } else {
    items.push(
      status.paused
        ? { label: 'Resume timer', click: resumeTimer }
        : { label: 'Pause timer', click: pauseTimer },
      { label: 'Cancel timer', click: cancelTimer }
    );
  }

  items.push(
    { type: 'separator' },
    { label: 'Climb to another tab/window', click: () => { petSleeping = false; if (petWindow && !petWindow.isDestroyed()) petWindow.show(); void startWanderStep({ force: true }); } },
    {
      label: 'Actions & Breaks',
      submenu: [
        { label: 'Pump dumbbell curls', click: () => { petSleeping = false; stopMovement(null); sendToPet('workout', {}); } },
        { label: 'Double-bicep flex', click: () => { petSleeping = false; stopMovement(null); sendToPet('flex', {}); } },
        { label: 'Overhead stretch', click: () => { petSleeping = false; stopMovement(null); sendToPet('stretch', {}); } },
        { label: 'Water bottle sip', click: () => { petSleeping = false; stopMovement(null); sendToPet('hydrate-anim', {}); } }
      ]
    },
    {
      label: 'Let Chimtu wander',
      type: 'checkbox',
      checked: settings.roamingEnabled,
      click: () => updateSettings({ roamingEnabled: !settings.roamingEnabled })
    },
    { type: 'separator' },
    { label: 'Pitch an idea...', click: () => { if (petWindow && !petWindow.isDestroyed()) petWindow.show(); sendToPet('open-pitch', {}); } },
    { label: 'Stats & Ideas...', click: openDashboardWindow },
    {
      label: settings.dnd ? 'Turn off Do Not Disturb' : 'Do Not Disturb',
      type: 'checkbox',
      checked: settings.dnd,
      click: () => updateSettings({ dnd: !settings.dnd })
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
  );

  if (petWindow && !petWindow.isDestroyed()) {
    items.push({
      label: petWindow.isVisible() ? 'Hide Chimtu' : 'Show Chimtu',
      click: togglePetVisibility
    });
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
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(buildActionMenuTemplate()));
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
  tray.setToolTip('Chimtu — Focus Companion');
  tray.on('click', togglePetVisibility);
  updateTrayMenu();
}

function configureWebSecurity(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
}

function openDashboardWindow() {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.show();
    dashboardWindow.focus();
    pushDashboardUpdate();
    return;
  }

  dashboardWindow = new BrowserWindow({
    width: 420,
    height: 560,
    minWidth: 360,
    minHeight: 460,
    title: 'Chimtu — Stats & Ideas',
    backgroundColor: '#151821',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  configureWebSecurity(dashboardWindow);
  dashboardWindow.loadFile('dashboard.html');
  dashboardWindow.on('closed', () => {
    dashboardWindow = null;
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
  });
  petWindow.webContents.on('context-menu', (event) => {
    event.preventDefault();
    petMenu().popup({ window: petWindow });
  });
  petWindow.on('moved', savePositionSoon);
  petWindow.on('show', updateTrayMenu);
  petWindow.on('hide', updateTrayMenu);
}

ipcMain.handle('focus-status', () => buildFocusStatus(timerState));
ipcMain.handle('get-settings', () => settings);
ipcMain.handle('open-pet-menu', () => petMenu().popup({ window: petWindow }));
ipcMain.handle('open-dashboard', () => openDashboardWindow());
ipcMain.handle('start-timer', (_event, payload) => {
  const minutes = payload?.minutes ?? 25;
  const kind = payload?.kind === 'break' ? 'break' : 'focus';
  return startTimer(minutes, kind);
});
ipcMain.handle('pause-timer', () => pauseTimer());
ipcMain.handle('resume-timer', () => resumeTimer());
ipcMain.handle('cancel-timer', () => cancelTimer());
ipcMain.handle('get-dashboard-data', () => getDashboardSnapshot());
ipcMain.handle('update-settings', (_event, patch) => updateSettings(patch));
ipcMain.handle('delete-idea', (_event, ideaId) => {
  deleteLocalIdea(ideasFile(), String(ideaId || ''));
  pushDashboardUpdate();
  return getDashboardSnapshot();
});
ipcMain.handle('retry-sync-ideas', async () => {
  const pending = loadLocalIdeas(ideasFile()).filter((item) => !item.synced);
  const syncedIds = [];
  for (const item of pending) {
    const res = await relayToUiPath('idea-pitched', { idea: item.idea });
    if (res.synced) syncedIds.push(item.id);
  }
  markIdeasSynced(ideasFile(), syncedIds);
  pushDashboardUpdate();
  return {
    attempted: pending.length,
    synced: syncedIds.length,
    snapshot: getDashboardSnapshot()
  };
});
ipcMain.handle('pitch-idea', async (_event, idea) => {
  const text = String(idea || '').trim().slice(0, 500);
  if (!text) return { ok: false, message: 'Tell Chimtu a little more about your idea.' };

  const syncResult = await relayToUiPath('idea-pitched', { idea: text });
  try {
    saveLocalIdea(ideasFile(), text, { synced: syncResult.synced });
    pushDashboardUpdate();
  } catch (error) {
    console.error('Unable to save idea locally:', error.message);
  }

  const message = syncResult.synced
    ? 'Idea saved & synced with UiPath!'
    : syncResult.configured
      ? 'Idea saved locally (UiPath sync failed).'
      : 'Idea saved locally!';

  return { ok: true, synced: syncResult.synced, message };
});

ipcMain.on('pitch-open', (_event, open) => {
  pitchOpen = Boolean(open);
  if (pitchOpen) {
    stopMovement('idle');
  } else {
    scheduleNextWander(8000);
  }
});

ipcMain.on('begin-pet-drag', (_event, offset) => {
  stopMovement('idle');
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
  savePositionSoon();
  scheduleNextWander(14000);
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  loadSettings();
  createWindow();
  createTray();
  startWellnessCues();
  scheduleNextWander(7000);
});

app.on('window-all-closed', (event) => {
  if (!quitting) event.preventDefault();
});

app.on('before-quit', () => {
  quitting = true;
  clearActiveTimer();
  clearTimeout(wanderTimer);
  clearInterval(moveFrameTimer);
  clearInterval(stretchTimer);
  clearInterval(hydrationTimer);
  clearTimeout(positionSaveTimer);
  saveCurrentPosition();
});
