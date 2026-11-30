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
  recordCompletedSession,
  computeDailyStats,
  computeWeeklyHistory,
  computeGymRank,
  isPositionVisible,
  validateWebhookUrl,
  formatDurationCompact,
  buildFocusStatus,
  loadLocalIdeas,
  saveLocalIdea,
  markIdeasSynced,
  deleteLocalIdea,
  parseWmctrlWindows,
  getFloorY,
  pickWanderTarget,
  evaluatePerchedWindow,
  buildMovementWaypoints,
  evaluateTaskReminder,
  getTasksSnapshot,
  addLocalTask,
  completeLocalTask,
  pinLocalTask,
  setLocalTaskDeadline
} = require('./lib/chimtu-core');
const {
  loadAgentHistory,
  appendAgentTurn,
  clearAgentHistory,
  evaluateAgentCheckIn,
  runAgentTurn
} = require('./lib/chimtu-agent');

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
let perchWatchTimer;
let perchJumpTimer;
let perchCheckInFlight = false;
let trayTooltipTimer;
let autoCycleBreakTimer;
let taskReminderTimer;
let taskReminderState = {};
let agentCheckInState = {};
let perchedWindow = null;
let perchedCornerSide = null;
let boxHopChain = 0;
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

function tasksFile() {
  return userDataPath('chimtu-tasks.json');
}

function agentHistoryFile() {
  return userDataPath('chimtu-agent-history.json');
}

function pushTasksState() {
  const snap = getTasksSnapshot(tasksFile());
  sendToPet('task-watch-updated', { watchedTask: snap.watchedTask });
  pushDashboardUpdate();
  updateTrayMenu();
  updateTrayTooltip();
  return snap;
}

function checkTaskReminders() {
  const snap = getTasksSnapshot(tasksFile());
  sendToPet('task-watch-updated', { watchedTask: snap.watchedTask });
  updateTrayTooltip();

  if (settings.dnd || petSleeping) return;
  if (settings.taskReminders && snap.watchedTask) {
    const alert = evaluateTaskReminder(snap.watchedTask, taskReminderState);
    if (alert) {
      taskReminderState = alert.nextState;
      sendToPet('task-reminder', {
        message: alert.message,
        task: snap.watchedTask,
        overdue: alert.timing.overdue
      });
      return;
    }
  }

  const checkIn = evaluateAgentCheckIn(
    { ...getComputedStatsBundle(), tasks: snap, settings, sleeping: petSleeping },
    agentCheckInState
  );
  if (checkIn) {
    agentCheckInState = checkIn.nextState;
    appendAgentTurn(agentHistoryFile(), {
      role: 'assistant',
      text: checkIn.reply,
      provider: 'proactive-agent',
      actions: []
    });
    sendToPet('agent-reply', { state: checkIn.animation, message: checkIn.bubble });
    pushDashboardUpdate();
  }
}

function startTaskReminderLoop() {
  checkTaskReminders();
  taskReminderTimer = setInterval(checkTaskReminders, 30 * 1000);
}

function loadSettings() {
  settings = normalizeSettings(readJsonFile(settingsFile(), DEFAULT_SETTINGS));
  return settings;
}

function updateSettings(patch = {}) {
  settings = normalizeSettings({ ...settings, ...patch });
  writeJsonFile(settingsFile(), settings);
  sendToPet('settings-updated', { settings });
  pushPetRankUpdate();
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

function getComputedStatsBundle() {
  const rawStats = readJsonFile(statsFile(), { days: {} });
  const stats = computeDailyStats(rawStats, settings.dailyGoalSessions);
  return {
    stats,
    weeklyHistory: computeWeeklyHistory(rawStats, 7),
    gymRank: computeGymRank(stats)
  };
}

function pushPetRankUpdate() {
  const { gymRank } = getComputedStatsBundle();
  sendToPet('rank-updated', { gymRank });
}

function getDashboardSnapshot() {
  const { stats, weeklyHistory, gymRank } = getComputedStatsBundle();
  return {
    stats,
    weeklyHistory,
    gymRank,
    ideas: loadLocalIdeas(ideasFile()).slice().reverse(),
    settings,
    focus: buildFocusStatus(timerState),
    tasks: getTasksSnapshot(tasksFile()),
    agentHistory: loadAgentHistory(agentHistoryFile()),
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
    && !dragOffset
    && !pitchOpen
    && !inActiveFocus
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
  const inActiveFocus = Boolean(timerState && timerState.kind === 'focus' && timerState.pausedRemainingMs == null);
  if (inActiveFocus) return;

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
    const [x, y] = petWindow.getPosition();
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

    // Perched window disappeared, minimized, or became too narrow: immediate gravity drop.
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
    const inActiveFocus = Boolean(timerState && timerState.kind === 'focus' && timerState.pausedRemainingMs == null);
    sendToPet('motion-state', { state: petSleeping ? 'sleeping' : inActiveFocus ? 'focused' : 'idle' });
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
        const inActiveFocus = Boolean(timerState && timerState.kind === 'focus' && timerState.pausedRemainingMs == null);
        sendToPet('motion-state', { state: petSleeping ? 'sleeping' : inActiveFocus ? 'focused' : 'idle' });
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
            const inActiveFocus = Boolean(timerState && timerState.kind === 'focus' && timerState.pausedRemainingMs == null);
            if (!moveFrameTimer && !petSleeping && !dragOffset) {
              sendToPet('motion-state', { state: inActiveFocus ? 'focused' : 'idle' });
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

function updateTrayTooltip() {
  if (!tray) return;
  const status = buildFocusStatus(timerState);
  if (!status.active) {
    const watched = getTasksSnapshot(tasksFile()).watchedTask;
    if (watched && watched.timing?.hasDue) {
      tray.setToolTip(`Chimtu — Task: ${watched.title} (${watched.timing.label})`);
      return;
    }
    tray.setToolTip('Chimtu — Focus Companion');
    return;
  }
  const label = status.paused ? 'Paused' : status.kind === 'break' ? 'Break' : 'Focus';
  const taskSuffix = status.task ? ` (${status.task})` : '';
  tray.setToolTip(`Chimtu — ${label} ${formatDurationCompact(status.remainingSeconds)}${taskSuffix}`);
}

function syncTrayTooltipTicker() {
  clearInterval(trayTooltipTimer);
  trayTooltipTimer = undefined;
  updateTrayTooltip();
  if (timerState && timerState.pausedRemainingMs == null) {
    trayTooltipTimer = setInterval(updateTrayTooltip, 1000);
  }
}

function clearActiveTimer() {
  clearTimeout(activeTimer);
  activeTimer = undefined;
  clearTimeout(autoCycleBreakTimer);
  autoCycleBreakTimer = undefined;
  clearInterval(trayTooltipTimer);
  trayTooltipTimer = undefined;
  timerState = null;
}

function scheduleTimerCompletion(remainingMs, kind, minutes, task = '') {
  clearTimeout(activeTimer);
  activeTimer = setTimeout(() => {
    clearActiveTimer();
    if (kind === 'focus') {
      const nextStats = recordCompletedSession(readJsonFile(statsFile(), { days: {} }), minutes);
      writeJsonFile(statsFile(), nextStats);
      pushPetRankUpdate();
    }
    sendToPet('timer-complete', { kind, minutes, task, soundEnabled: settings.soundEnabled });
    pushDashboardUpdate();
    updateTrayMenu();
    updateTrayTooltip();
    scheduleNextWander(8000);

    if (kind === 'focus') {
      void relayToUiPath('focus-complete', { minutes, task }).then((syncResult) => {
        if (!settings.dnd) {
          sendToPet('cloud-status', { message: syncResult.message });
        }
      });
      if (settings.autoCycleBreak) {
        autoCycleBreakTimer = setTimeout(() => {
          autoCycleBreakTimer = undefined;
          if (!quitting && !timerState) {
            startTimer(5, 'break', '');
          }
        }, 3500);
      }
    }
  }, remainingMs);
}

function startTimer(minutes = 25, kind = 'focus', task = '') {
  const validMinutes = Math.min(180, Math.max(1, Math.round(Number(minutes) || 25)));
  const normalizedKind = kind === 'break' ? 'break' : 'focus';
  const cleanTask = String(task || '').trim().slice(0, 60);
  const totalMs = validMinutes * 60 * 1000;

  clearActiveTimer();
  petSleeping = false;
  if (normalizedKind === 'focus') {
    clearTimeout(wanderTimer);
    wanderTimer = undefined;
    startGravityFall({ withThud: false });
  }

  timerState = {
    kind: normalizedKind,
    minutes: validMinutes,
    task: cleanTask,
    totalMs,
    endAt: Date.now() + totalMs,
    pausedRemainingMs: null
  };

  scheduleTimerCompletion(totalMs, normalizedKind, validMinutes, cleanTask);
  sendToPet('timer-start', { kind: normalizedKind, minutes: validMinutes, task: cleanTask });
  syncTrayTooltipTicker();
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
  syncTrayTooltipTicker();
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
    stopMovement('focused');
    stopPerchWatcher();
  }
  scheduleTimerCompletion(remainingMs, timerState.kind, timerState.minutes, timerState.task);
  sendToPet('timer-resumed', { kind: timerState.kind });
  syncTrayTooltipTicker();
  pushDashboardUpdate();
  updateTrayMenu();
  return buildFocusStatus(timerState);
}

function cancelTimer() {
  if (!timerState) return false;
  clearActiveTimer();
  sendToPet('timer-cancelled', {});
  syncTrayTooltipTicker();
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

function summonChimtu() {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (petWindow.isMinimized()) petWindow.restore();
  if (!petWindow.isVisible()) petWindow.show();
  petWindow.setAlwaysOnTop(true);
  petWindow.moveTop();
  petWindow.focus();
  if (petSleeping) {
    petSleeping = false;
  }
  sendToPet('summon', {});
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
  const items = [
    { label: 'Ask Chimtu Agent...', accelerator: 'CommandOrControl+Shift+A', click: openAgentConsole },
    { type: 'separator' }
  ];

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
        { label: 'Pump push-ups', click: () => { petSleeping = false; stopMovement(null); sendToPet('pushups', {}); } },
        { label: 'Shadowbox combo', click: () => { petSleeping = false; stopMovement(null); sendToPet('shadowbox', {}); } },
        { type: 'separator' },
        { label: 'Overhead stretch', click: () => { petSleeping = false; stopMovement(null); sendToPet('stretch', {}); } },
        { label: 'Water bottle sip', click: () => { petSleeping = false; stopMovement(null); sendToPet('hydrate-anim', {}); } }
      ]
    },
    {
      label: 'Let Chimtu wander',
      type: 'checkbox',
      checked: settings.roamingEnabled,
      click: () => updateSettings({ roamingEnabled: !settings.roamingEnabled })
    }
  );

  const tasksSnap = getTasksSnapshot(tasksFile());
  const watched = tasksSnap.watchedTask;
  const tasksSubmenu = [];
  if (watched) {
    tasksSubmenu.push(
      { label: `${watched.title.slice(0, 34)} (${watched.timing?.label || 'No due time'})`, enabled: false },
      { type: 'separator' },
      {
        label: 'Remind me now',
        click: () => {
          const msg = watched.timing?.hasDue
            ? `Task "${watched.title}" — ${watched.timing.label}!`
            : `Next up: "${watched.title}"`;
          sendToPet('task-reminder', { message: msg, task: watched, overdue: Boolean(watched.timing?.overdue) });
        }
      },
      { label: 'Start 25m focus on this task', click: () => startTimer(25, 'focus', watched.title) },
      {
        label: 'Mark task complete',
        click: () => {
          completeLocalTask(tasksFile(), watched.id);
          pushTasksState();
          sendToPet('task-reminder', { message: `Completed "${watched.title}"!`, overdue: false });
        }
      },
      { type: 'separator' }
    );
  }
  tasksSubmenu.push({ label: 'Manage Tasks & Reminders...', click: () => openDashboardWindow() });

  items.push(
    { type: 'separator' },
    { label: 'Tasks & Reminders', submenu: tasksSubmenu },
    { label: 'Pitch an idea...', click: () => { if (petWindow && !petWindow.isDestroyed()) petWindow.show(); sendToPet('open-pitch', {}); } },
    { label: 'Agent Console & Stats...', click: openDashboardWindow },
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

function openDashboardWindow({ focusAgent = false } = {}) {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.show();
    dashboardWindow.focus();
    pushDashboardUpdate();
    if (focusAgent) dashboardWindow.webContents.send('focus-agent-input');
    return;
  }

  dashboardWindow = new BrowserWindow({
    width: 460,
    height: 740,
    minWidth: 380,
    minHeight: 520,
    title: 'Chimtu — Agent & Dashboard',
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
  if (focusAgent) {
    dashboardWindow.webContents.once('did-finish-load', () => {
      if (dashboardWindow && !dashboardWindow.isDestroyed()) {
        dashboardWindow.webContents.send('focus-agent-input');
      }
    });
  }
  dashboardWindow.on('closed', () => {
    dashboardWindow = null;
  });
}

function openAgentConsole() {
  openDashboardWindow({ focusAgent: true });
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
    pushPetRankUpdate();
    sendToPet('task-watch-updated', { watchedTask: getTasksSnapshot(tasksFile()).watchedTask });
    startGravityFall({ withThud: false });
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
ipcMain.handle('open-agent-console', () => openAgentConsole());

async function executeAgentActions(actions = []) {
  const executed = [];
  for (const act of actions) {
    if (!act || typeof act !== 'object') continue;
    if (act.type === 'start_timer') {
      startTimer(act.minutes || 25, act.kind === 'break' ? 'break' : 'focus', act.task || '');
      executed.push(`Started ${act.minutes || 25}m ${act.kind === 'break' ? 'break' : 'focus'}`);
    } else if (act.type === 'pause_timer') {
      pauseTimer();
      executed.push('Paused timer');
    } else if (act.type === 'resume_timer') {
      resumeTimer();
      executed.push('Resumed timer');
    } else if (act.type === 'cancel_timer') {
      cancelTimer();
      executed.push('Cancelled timer');
    } else if (act.type === 'add_task' && act.title) {
      const created = addLocalTask(tasksFile(), {
        title: act.title,
        targetAt: act.targetAt || null
      });
      if (act.pin && created?.task?.id) {
        pinLocalTask(tasksFile(), created.task.id);
      }
      pushTasksState();
      executed.push(`Added task "${act.title}"`);
    } else if (act.type === 'complete_task' && act.taskId) {
      completeLocalTask(tasksFile(), act.taskId);
      pushTasksState();
      executed.push(`Completed "${act.title || 'task'}"`);
    } else if (act.type === 'snooze_task' && act.taskId) {
      const snap = getTasksSnapshot(tasksFile());
      const target = snap.pending.find((t) => t.id === act.taskId);
      const baseMs = target?.dueAt ? Math.max(Date.now(), Date.parse(target.dueAt) || Date.now()) : Date.now();
      const nextIso = new Date(baseMs + (act.minutes || 15) * 60000).toISOString();
      delete taskReminderState[String(act.taskId)];
      setLocalTaskDeadline(tasksFile(), act.taskId, nextIso);
      pushTasksState();
      executed.push(`Snoozed "${act.title || 'task'}" +${act.minutes || 15}m`);
    } else if (act.type === 'save_idea' && act.idea) {
      const syncResult = await relayToUiPath('idea-pitched', { idea: act.idea });
      saveLocalIdea(ideasFile(), act.idea, { synced: syncResult.synced });
      executed.push(syncResult.synced ? 'Saved & synced note' : 'Saved note locally');
    } else if (act.type === 'set_setting' && act.patch) {
      updateSettings(act.patch);
      executed.push('Updated settings');
    } else if (act.type === 'pet_action') {
      if (act.animation === 'climb') {
        petSleeping = false;
        if (petWindow && !petWindow.isDestroyed()) petWindow.show();
        void startWanderStep({ force: true });
      } else if (act.animation === 'sleep') {
        petSleeping = true;
        stopMovement(null);
      } else if (act.animation === 'wake') {
        petSleeping = false;
        if (petWindow && !petWindow.isDestroyed()) petWindow.show();
        scheduleNextWander(9000);
      } else {
        petSleeping = false;
        stopMovement(null);
        if (petWindow && !petWindow.isDestroyed()) petWindow.show();
      }
      updateTrayMenu();
      executed.push(`Pet: ${act.animation}`);
    }
  }
  return executed;
}

ipcMain.handle('agent-ask', async (_event, rawMessage) => {
  const message = String(rawMessage || '').trim().slice(0, 500);
  if (!message) return { ok: false, snapshot: getDashboardSnapshot() };

  appendAgentTurn(agentHistoryFile(), { role: 'user', text: message, provider: 'user' });
  const context = {
    ...getComputedStatsBundle(),
    focus: buildFocusStatus(timerState),
    tasks: getTasksSnapshot(tasksFile()),
    ideas: loadLocalIdeas(ideasFile()).slice().reverse(),
    settings,
    sleeping: petSleeping
  };

  const result = await runAgentTurn({
    message,
    context,
    provider: settings.agentProvider,
    ollamaModel: settings.ollamaModel,
    relayToUiPath
  });

  const executed = await executeAgentActions(result.actions);
  appendAgentTurn(agentHistoryFile(), {
    role: 'assistant',
    text: result.reply,
    provider: result.provider,
    actions: executed
  });

  if (petWindow && !petWindow.isDestroyed()) {
    sendToPet('agent-reply', {
      state: result.animation || 'idle',
      message: result.bubble || result.reply.slice(0, 28)
    });
  }

  pushDashboardUpdate();
  return { ok: true, result, executed, snapshot: getDashboardSnapshot() };
});

ipcMain.handle('agent-clear', () => {
  clearAgentHistory(agentHistoryFile());
  pushDashboardUpdate();
  return { ok: true, snapshot: getDashboardSnapshot() };
});
ipcMain.handle('start-timer', (_event, payload) => {
  const minutes = payload?.minutes ?? 25;
  const kind = payload?.kind === 'break' ? 'break' : 'focus';
  const task = payload?.task ?? '';
  return startTimer(minutes, kind, task);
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

ipcMain.handle('tasks-add', (_event, payload) => {
  addLocalTask(tasksFile(), payload || {});
  pushTasksState();
  checkTaskReminders();
  return { ok: true, snapshot: getDashboardSnapshot() };
});
ipcMain.handle('tasks-complete', (_event, taskId) => {
  completeLocalTask(tasksFile(), taskId);
  pushTasksState();
  checkTaskReminders();
  return { ok: true, snapshot: getDashboardSnapshot() };
});
ipcMain.handle('tasks-pin', (_event, taskId) => {
  pinLocalTask(tasksFile(), taskId);
  pushTasksState();
  checkTaskReminders();
  return { ok: true, snapshot: getDashboardSnapshot() };
});
ipcMain.handle('tasks-set-deadline', (_event, payload) => {
  if (payload?.taskId) delete taskReminderState[String(payload.taskId)];
  setLocalTaskDeadline(tasksFile(), payload?.taskId, payload?.targetAt || null);
  pushTasksState();
  checkTaskReminders();
  return { ok: true, snapshot: getDashboardSnapshot() };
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
  startWellnessCues();
  startTaskReminderLoop();
  scheduleNextWander(3500);

  const registered = globalShortcut.register('CommandOrControl+Shift+C', summonChimtu);
  if (!registered) {
    console.warn('Could not register global shortcut CommandOrControl+Shift+C');
  }
  const registeredAgent = globalShortcut.register('CommandOrControl+Shift+A', openAgentConsole);
  if (!registeredAgent) {
    console.warn('Could not register global shortcut CommandOrControl+Shift+A');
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
  clearActiveTimer();
  stopPerchWatcher();
  clearTimeout(wanderTimer);
  clearInterval(moveFrameTimer);
  clearInterval(stretchTimer);
  clearInterval(hydrationTimer);
  clearInterval(taskReminderTimer);
  clearTimeout(positionSaveTimer);
  saveCurrentPosition();
});
