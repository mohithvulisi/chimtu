const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WINDOW_SIZE = { width: 148, height: 168 };
const MAX_LOCAL_IDEAS = 200;
const MAX_STAT_DAYS = 90;

const DEFAULT_SETTINGS = {
  dailyGoalSessions: 4,
  soundEnabled: true,
  wellnessReminders: true,
  pepTalksEnabled: true,
  roamingEnabled: true,
  dnd: false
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
  const goal = Number(raw?.dailyGoalSessions);
  return {
    dailyGoalSessions: Number.isFinite(goal) ? Math.min(20, Math.max(1, Math.round(goal))) : DEFAULT_SETTINGS.dailyGoalSessions,
    soundEnabled: typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    wellnessReminders: typeof raw?.wellnessReminders === 'boolean' ? raw.wellnessReminders : DEFAULT_SETTINGS.wellnessReminders,
    pepTalksEnabled: typeof raw?.pepTalksEnabled === 'boolean' ? raw.pepTalksEnabled : DEFAULT_SETTINGS.pepTalksEnabled,
    roamingEnabled: typeof raw?.roamingEnabled === 'boolean' ? raw.roamingEnabled : DEFAULT_SETTINGS.roamingEnabled,
    dnd: typeof raw?.dnd === 'boolean' ? raw.dnd : DEFAULT_SETTINGS.dnd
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

function computePerchForWindow(win, workArea, windowSize = WINDOW_SIZE, rng = Math.random) {
  if (!win || !workArea) return null;
  const minX = Math.max(workArea.x + 8, win.x + 24);
  const maxX = Math.min(workArea.x + workArea.width - windowSize.width - 8, win.x + win.width - windowSize.width - 24);
  if (maxX < minX) return null;

  const rawY = win.y - windowSize.height + 16;
  const y = Math.min(
    workArea.y + workArea.height - windowSize.height,
    Math.max(workArea.y, rawY)
  );
  const x = Math.round(minX + rng() * (maxX - minX));
  return { x, y, title: win.title };
}

function pickWanderTarget({
  currentPos = { x: 0, y: 0 },
  windows = [],
  workArea,
  windowSize = WINDOW_SIZE,
  lastTargetTitle = '',
  rng = Math.random
}) {
  const perches = windows
    .map((win) => computePerchForWindow(win, workArea, windowSize, rng))
    .filter(Boolean);

  if (perches.length > 0 && rng() < 0.78) {
    const distinct = perches.filter((p) => p.title !== lastTargetTitle);
    const pool = distinct.length > 0 ? distinct : perches;
    const chosen = pool[Math.floor(rng() * pool.length)];
    return { x: chosen.x, y: chosen.y, mode: 'perch', title: chosen.title };
  }

  const minX = workArea.x + 12;
  const maxX = Math.max(minX, workArea.x + workArea.width - windowSize.width - 12);
  const floorY = workArea.y + workArea.height - windowSize.height - 4;
  let targetX = Math.round(minX + rng() * (maxX - minX));
  if (Math.abs(targetX - currentPos.x) < 60 && maxX - minX > 120) {
    targetX = currentPos.x > (minX + maxX) / 2 ? minX + 20 : maxX - 20;
  }
  return { x: targetX, y: floorY, mode: 'floor', title: '' };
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

module.exports = {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
  readJsonFile,
  writeJsonFile,
  normalizeSettings,
  localDateKey,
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
  computePerchForWindow,
  pickWanderTarget,
  buildMovementWaypoints
};
