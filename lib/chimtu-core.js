const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WINDOW_SIZE = { width: 80, height: 92 };
const MAX_LOCAL_IDEAS = 200;
const MAX_STAT_DAYS = 90;

const DEFAULT_SETTINGS = {
  dailyGoalSessions: 4,
  soundEnabled: true,
  wellnessReminders: true,
  pepTalksEnabled: true,
  roamingEnabled: true,
  autoCycleBreak: false,
  taskReminders: true,
  dnd: false,
  agentProvider: 'local',
  ollamaModel: 'llama3.2'
};

const GYM_RANKS = [
  { tier: 'warmup', minScore: 0, title: 'Warmup', flair: '' },
  { tier: 'pump', minScore: 2, title: 'Pumped', flair: 'rank-gold' },
  { tier: 'iron', minScore: 6, title: 'Iron Lifter', flair: 'rank-gold' },
  { tier: 'beast', minScore: 14, title: 'Beast Mode', flair: 'rank-champ' },
  { tier: 'legend', minScore: 30, title: 'Gym Legend', flair: 'rank-champ' }
];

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
  const goal = Number(raw?.dailyGoalSessions);
  const provider = ['local', 'ollama', 'uipath'].includes(raw?.agentProvider) ? raw.agentProvider : DEFAULT_SETTINGS.agentProvider;
  const ollamaModel = String(raw?.ollamaModel || DEFAULT_SETTINGS.ollamaModel).trim().slice(0, 64) || DEFAULT_SETTINGS.ollamaModel;
  return {
    dailyGoalSessions: Number.isFinite(goal) ? Math.min(20, Math.max(1, Math.round(goal))) : DEFAULT_SETTINGS.dailyGoalSessions,
    soundEnabled: typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    wellnessReminders: typeof raw?.wellnessReminders === 'boolean' ? raw.wellnessReminders : DEFAULT_SETTINGS.wellnessReminders,
    pepTalksEnabled: typeof raw?.pepTalksEnabled === 'boolean' ? raw.pepTalksEnabled : DEFAULT_SETTINGS.pepTalksEnabled,
    roamingEnabled: typeof raw?.roamingEnabled === 'boolean' ? raw.roamingEnabled : DEFAULT_SETTINGS.roamingEnabled,
    autoCycleBreak: typeof raw?.autoCycleBreak === 'boolean' ? raw.autoCycleBreak : DEFAULT_SETTINGS.autoCycleBreak,
    taskReminders: typeof raw?.taskReminders === 'boolean' ? raw.taskReminders : DEFAULT_SETTINGS.taskReminders,
    dnd: typeof raw?.dnd === 'boolean' ? raw.dnd : DEFAULT_SETTINGS.dnd,
    agentProvider: provider,
    ollamaModel
  };
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function recordCompletedSession(rawStats, minutes, now = new Date()) {
  const stats = rawStats && typeof rawStats.days === 'object' && rawStats.days !== null
    ? { days: { ...rawStats.days } }
    : { days: {} };

  const key = localDateKey(now);
  const prev = stats.days[key] || { sessions: 0, minutes: 0 };
  const validMinutes = Number.isFinite(Number(minutes)) && Number(minutes) > 0 ? Math.round(Number(minutes)) : 0;

  stats.days[key] = {
    sessions: (Number(prev.sessions) || 0) + 1,
    minutes: (Number(prev.minutes) || 0) + validMinutes
  };

  const trimmedKeys = Object.keys(stats.days).sort().slice(-MAX_STAT_DAYS);
  const days = {};
  for (const k of trimmedKeys) days[k] = stats.days[k];
  return { days };
}

function computeDailyStats(rawStats, dailyGoalSessions = DEFAULT_SETTINGS.dailyGoalSessions, now = new Date()) {
  const days = rawStats && typeof rawStats.days === 'object' && rawStats.days !== null ? rawStats.days : {};
  const todayKey = localDateKey(now);
  const today = days[todayKey] || { sessions: 0, minutes: 0 };

  let totalSessions = 0;
  let totalMinutes = 0;
  for (const entry of Object.values(days)) {
    totalSessions += Number(entry?.sessions) || 0;
    totalMinutes += Number(entry?.minutes) || 0;
  }

  let streakDays = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if ((Number(days[todayKey]?.sessions) || 0) === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while ((Number(days[localDateKey(cursor)]?.sessions) || 0) > 0) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    todaySessions: Number(today.sessions) || 0,
    todayMinutes: Number(today.minutes) || 0,
    streakDays,
    totalSessions,
    totalMinutes,
    dailyGoalSessions
  };
}

/**
 * Returns daily session and minute totals for the trailing `numDays` local calendar days.
 */
function computeWeeklyHistory(rawStats, numDays = 7, now = new Date()) {
  const days = rawStats && typeof rawStats.days === 'object' && rawStats.days !== null ? rawStats.days : {};
  const count = Math.min(30, Math.max(1, Math.round(Number(numDays) || 7)));
  const history = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = localDateKey(day);
    const entry = days[key] || { sessions: 0, minutes: 0 };
    history.push({
      key,
      label: day.toLocaleDateString('en-US', { weekday: 'short' }),
      sessions: Number(entry.sessions) || 0,
      minutes: Number(entry.minutes) || 0
    });
  }
  return history;
}

/**
 * Computes Chimtu's gym rank and unlockable pixel-art flair from focus stats.
 */
function computeGymRank(stats = {}) {
  const totalSessions = Number(stats?.totalSessions) || 0;
  const streakDays = Number(stats?.streakDays) || 0;
  const todayGoalHit = (Number(stats?.todaySessions) || 0) >= Math.max(1, Number(stats?.dailyGoalSessions) || 4);
  const score = totalSessions + streakDays * 2 + (todayGoalHit ? 2 : 0);

  let currentIdx = 0;
  for (let i = 0; i < GYM_RANKS.length; i += 1) {
    if (score >= GYM_RANKS[i].minScore) currentIdx = i;
  }

  const current = GYM_RANKS[currentIdx];
  const next = GYM_RANKS[currentIdx + 1] || null;
  const progressPct = next
    ? Math.min(100, Math.round(((score - current.minScore) / (next.minScore - current.minScore)) * 100))
    : 100;

  return {
    tier: current.tier,
    title: current.title,
    flair: current.flair,
    score,
    nextTitle: next ? next.title : null,
    pointsToNext: next ? Math.max(0, next.minScore - score) : 0,
    progressPct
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

function validateWebhookUrl(endpoint) {
  const url = new URL(String(endpoint || ''));
  if (url.protocol !== 'https:') {
    throw new Error('The UiPath Flow webhook must use HTTPS.');
  }
  return url;
}

function formatDurationCompact(remainingSeconds) {
  const total = Math.max(0, Math.round(Number(remainingSeconds) || 0));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function buildFocusStatus(timerState, now = Date.now()) {
  if (!timerState || !timerState.totalMs) {
    return { active: false, paused: false, kind: 'focus', remainingSeconds: 0, totalSeconds: 0, progress: 0 };
  }
  const paused = Boolean(timerState.pausedRemainingMs != null);
  const remainingMs = paused
    ? Math.max(0, timerState.pausedRemainingMs)
    : Math.max(0, timerState.endAt - now);
  const totalSeconds = Math.max(1, Math.round(timerState.totalMs / 1000));
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const progress = Math.min(1, Math.max(0, 1 - remainingMs / timerState.totalMs));

  return {
    active: true,
    paused,
    kind: timerState.kind === 'break' ? 'break' : 'focus',
    task: String(timerState.task || ''),
    remainingSeconds,
    totalSeconds,
    progress
  };
}

function loadLocalIdeas(filePath) {
  const parsed = readJsonFile(filePath, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item, idx) => ({
    id: item?.id || `legacy-${idx}-${item?.occurredAt || ''}`,
    occurredAt: String(item?.occurredAt || ''),
    idea: String(item?.idea || ''),
    synced: Boolean(item?.synced)
  })).filter((item) => item.idea);
}

function saveLocalIdea(filePath, ideaText, { synced = false, occurredAt = new Date().toISOString() } = {}) {
  const existing = loadLocalIdeas(filePath);
  const entry = {
    id: crypto.randomUUID(),
    occurredAt,
    idea: ideaText,
    synced: Boolean(synced)
  };
  const updated = [...existing, entry].slice(-MAX_LOCAL_IDEAS);
  writeJsonFile(filePath, updated);
  return entry;
}

function markIdeasSynced(filePath, syncedIds = []) {
  if (!syncedIds.length) return loadLocalIdeas(filePath);
  const idSet = new Set(syncedIds);
  const updated = loadLocalIdeas(filePath).map((item) => (
    idSet.has(item.id) ? { ...item, synced: true } : item
  ));
  writeJsonFile(filePath, updated);
  return updated;
}

function deleteLocalIdea(filePath, ideaId) {
  const updated = loadLocalIdeas(filePath).filter((item) => item.id !== ideaId);
  writeJsonFile(filePath, updated);
  return updated;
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
    if (!title || title === 'Chimtu' || title.startsWith('Chimtu —')) continue;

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

/**
 * Parses a task's deadline timestamp, preferring any local exact override (`targetAt`)
 * and converting Google Tasks' midnight-UTC date-only `due` values to local end-of-day.
 */
function parseTaskDueMs(task) {
  if (!task) return null;
  if (task.targetAt) {
    const overrideMs = Date.parse(String(task.targetAt));
    if (Number.isFinite(overrideMs)) return overrideMs;
  }
  if (!task.due) return null;
  const dueStr = String(task.due).trim();
  const dateOnlyMatch = dueStr.match(/^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z$/);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999).getTime();
  }
  const parsed = Date.parse(dueStr);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Formats a signed millisecond delta into a compact human-readable time remaining label.
 */
function formatTimeRemaining(remainingMs) {
  const ms = Number(remainingMs);
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) {
    const overMins = Math.max(1, Math.floor(Math.abs(ms) / 60000));
    if (overMins < 60) return `Overdue ${overMins}m`;
    const overHours = Math.floor(overMins / 60);
    if (overHours < 24) return `Overdue ${overHours}h ${overMins % 60}m`;
    return `Overdue ${Math.floor(overHours / 24)}d`;
  }
  const totalMinutes = Math.ceil(ms / 60000);
  if (totalMinutes <= 1) return '<1m left';
  if (totalMinutes < 60) return `${totalMinutes}m left`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`;
}

/**
 * Computes deadline status and time remaining for a Google Task or local watched task.
 */
function computeTaskTimeRemaining(task, now = Date.now()) {
  const dueMs = parseTaskDueMs(task);
  if (!Number.isFinite(dueMs)) {
    return { hasDue: false, dueMs: null, remainingMs: null, overdue: false, urgent: false, label: 'No due time' };
  }
  const remainingMs = dueMs - now;
  const overdue = remainingMs <= 0;
  const urgent = !overdue && remainingMs <= 30 * 60 * 1000;
  return {
    hasDue: true,
    dueMs,
    remainingMs,
    overdue,
    urgent,
    label: formatTimeRemaining(remainingMs)
  };
}

/**
 * Decides whether Chimtu should speak a reminder for a watched task without repeating thresholds.
 */
function evaluateTaskReminder(task, sentState = {}, now = Date.now()) {
  if (!task || task.status === 'completed') return null;
  const timing = computeTaskTimeRemaining(task, now);
  if (!timing.hasDue) return null;

  const taskKey = String(task.id || task.title || '');
  const prev = sentState[taskKey] || {};
  const minsLeft = timing.remainingMs / 60000;

  let tier = null;
  if (timing.overdue) {
    if (!prev.overdueAlertedAt || now - prev.overdueAlertedAt >= 30 * 60 * 1000) {
      tier = 'overdue';
    }
  } else if (minsLeft <= 1) {
    if (!prev.sent1m) tier = '1m';
  } else if (minsLeft <= 5) {
    if (!prev.sent5m) tier = '5m';
  } else if (minsLeft <= 15) {
    if (!prev.sent15m) tier = '15m';
  } else if (minsLeft <= 60) {
    if (!prev.sent60m && (!prev.lastPeriodicAt || now - prev.lastPeriodicAt >= 30 * 60 * 1000)) {
      tier = '60m';
    }
  } else if (!prev.lastPeriodicAt || now - prev.lastPeriodicAt >= 45 * 60 * 1000) {
    tier = 'periodic';
  }

  if (!tier) return null;

  const title = String(task.title || 'Task').trim().slice(0, 44);
  const message = timing.overdue
    ? `Task overdue: "${title}" (${timing.label})!`
    : `Task "${title}" — ${timing.label}!`;

  const nextTaskState = {
    ...prev,
    lastPeriodicAt: now,
    ...(tier === 'overdue' ? { overdueAlertedAt: now } : {}),
    ...(tier === '1m' ? { sent1m: true } : {}),
    ...(tier === '5m' ? { sent5m: true } : {}),
    ...(tier === '15m' ? { sent15m: true } : {}),
    ...(tier === '60m' ? { sent60m: true } : {})
  };

  return {
    tier,
    message,
    timing,
    nextState: { ...sentState, [taskKey]: nextTaskState }
  };
}

function loadTasksStore(filePath) {
  const parsed = readJsonFile(filePath, null);
  if (!parsed || typeof parsed !== 'object') {
    return { pinnedTaskId: '', tasks: [] };
  }
  const tasks = Array.isArray(parsed.tasks)
    ? parsed.tasks.filter((t) => t && t.title && t.status !== 'completed').map((t, idx) => ({
        id: String(t.id || `task-${idx}`),
        title: String(t.title).trim(),
        status: 'needsAction',
        due: t.due || null,
        targetAt: t.targetAt || null
      }))
    : [];
  const pinnedTaskId = tasks.some((t) => t.id === parsed.pinnedTaskId) ? String(parsed.pinnedTaskId) : '';
  return { pinnedTaskId, tasks };
}

function getTasksSnapshot(filePath, now = Date.now()) {
  const store = loadTasksStore(filePath);
  const enriched = store.tasks
    .map((t) => {
      const timing = computeTaskTimeRemaining(t, now);
      return {
        ...t,
        pinned: t.id === store.pinnedTaskId,
        timing
      };
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.timing.hasDue !== b.timing.hasDue) return a.timing.hasDue ? -1 : 1;
      if (a.timing.hasDue && b.timing.hasDue) return a.timing.dueMs - b.timing.dueMs;
      return 0;
    });

  const pinnedTask = enriched.find((t) => t.pinned) || null;
  const soonestDue = enriched.find((t) => t.timing.hasDue) || null;
  return {
    pinnedTaskId: store.pinnedTaskId,
    tasks: enriched,
    watchedTask: pinnedTask || soonestDue || null
  };
}

/**
 * Resolves a 24h "HH:MM" clock time to the next upcoming local ISO timestamp (today or tomorrow).
 */
function resolveClockTimeTarget(hhmm, now = Date.now()) {
  const match = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

  const base = new Date(now);
  const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, 0, 0);
  if (candidate.getTime() <= now) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.toISOString();
}

function addLocalTask(filePath, { title, minutesFromNow, clockTime } = {}, now = Date.now()) {
  const cleanTitle = String(title || '').trim().slice(0, 120);
  if (!cleanTitle) throw new Error('Enter a task title.');

  const store = loadTasksStore(filePath);
  const mins = Number(minutesFromNow);
  let targetAt = null;
  if (clockTime) {
    targetAt = resolveClockTimeTarget(clockTime, now);
  }
  if (!targetAt && Number.isFinite(mins) && mins > 0) {
    targetAt = new Date(now + mins * 60 * 1000).toISOString();
  }
  const id = `task-${crypto.randomUUID()}`;
  store.tasks.push({
    id,
    title: cleanTitle,
    status: 'needsAction',
    due: targetAt,
    targetAt
  });
  if (!store.pinnedTaskId) store.pinnedTaskId = id;
  writeJsonFile(filePath, store);
  return getTasksSnapshot(filePath, now);
}

function completeLocalTask(filePath, taskId, now = Date.now()) {
  const id = String(taskId || '').trim();
  const store = loadTasksStore(filePath);
  store.tasks = store.tasks.filter((t) => t.id !== id);
  if (store.pinnedTaskId === id) store.pinnedTaskId = '';
  writeJsonFile(filePath, store);
  return getTasksSnapshot(filePath, now);
}

function pinLocalTask(filePath, taskId, now = Date.now()) {
  const id = String(taskId || '').trim();
  const store = loadTasksStore(filePath);
  store.pinnedTaskId = store.pinnedTaskId === id ? '' : id;
  writeJsonFile(filePath, store);
  return getTasksSnapshot(filePath, now);
}

function setLocalTaskDeadline(filePath, taskId, targetAtIso, now = Date.now()) {
  const id = String(taskId || '').trim();
  const store = loadTasksStore(filePath);
  const ms = targetAtIso ? Date.parse(String(targetAtIso)) : Number.NaN;
  const normalizedIso = Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  store.tasks = store.tasks.map((t) => (
    t.id === id ? { ...t, targetAt: normalizedIso, due: normalizedIso } : t
  ));
  writeJsonFile(filePath, store);
  return getTasksSnapshot(filePath, now);
}

module.exports = {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  GYM_RANKS,
  readJsonFile,
  writeJsonFile,
  normalizeSettings,
  localDateKey,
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
  isWindowFullscreen,
  computePerchForWindow,
  computeEdgeClimbPlan,
  computeBoxJumpPlan,
  buildEdgeDescendWaypoints,
  filterObscuredWindows,
  pickWanderTarget,
  evaluatePerchedWindow,
  buildMovementWaypoints,
  parseTaskDueMs,
  formatTimeRemaining,
  computeTaskTimeRemaining,
  evaluateTaskReminder,
  resolveClockTimeTarget,
  getTasksSnapshot,
  addLocalTask,
  completeLocalTask,
  pinLocalTask,
  setLocalTaskDeadline
};
