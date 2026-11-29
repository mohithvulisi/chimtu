const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  WINDOW_SIZE,
  DEFAULT_SETTINGS,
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
} = require('../lib/chimtu-core');

test('normalizeSettings clamps goal and preserves defaults', () => {
  assert.deepEqual(normalizeSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ dailyGoalSessions: 50, dnd: true, soundEnabled: false, roamingEnabled: false }), {
    dailyGoalSessions: 20,
    soundEnabled: false,
    wellnessReminders: true,
    pepTalksEnabled: true,
    roamingEnabled: false,
    dnd: true
  });
  assert.equal(normalizeSettings({ dailyGoalSessions: -3 }).dailyGoalSessions, 1);
});

test('recordCompletedSession and computeDailyStats track sessions, minutes, and streaks', () => {
  const day1 = new Date(2026, 10, 27, 10, 0, 0);
  const day2 = new Date(2026, 10, 28, 11, 0, 0);
  const day3 = new Date(2026, 10, 29, 12, 0, 0);

  let stats = recordCompletedSession({ days: {} }, 25, day1);
  stats = recordCompletedSession(stats, 50, day2);
  stats = recordCompletedSession(stats, 25, day3);
  stats = recordCompletedSession(stats, 25, day3);

  const summary = computeDailyStats(stats, 4, day3);
  assert.equal(summary.todaySessions, 2);
  assert.equal(summary.todayMinutes, 50);
  assert.equal(summary.streakDays, 3);
  assert.equal(summary.totalSessions, 4);
  assert.equal(summary.totalMinutes, 125);
  assert.equal(localDateKey(day3), '2026-11-29');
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
    '0x02000002  0 120 180 1100 720 host Chimtu — Stats & Ideas',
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

test('validateWebhookUrl requires HTTPS URLs', () => {
  const url = validateWebhookUrl('https://cloud.uipath.com/webhook/abc');
  assert.equal(url.protocol, 'https:');
  assert.throws(() => validateWebhookUrl('http://cloud.uipath.com/webhook/abc'), /HTTPS/);
  assert.throws(() => validateWebhookUrl('not-a-url'));
});

test('buildFocusStatus handles idle, running, and paused timers', () => {
  assert.deepEqual(buildFocusStatus(null), {
    active: false,
    paused: false,
    kind: 'focus',
    remainingSeconds: 0,
    totalSeconds: 0,
    progress: 0
  });

  const running = buildFocusStatus({
    kind: 'focus',
    totalMs: 25 * 60 * 1000,
    endAt: 2_000_000,
    pausedRemainingMs: null
  }, 1_500_000);
  assert.equal(running.active, true);
  assert.equal(running.paused, false);
  assert.equal(running.kind, 'focus');
  assert.equal(running.remainingSeconds, 500);
  assert.equal(running.totalSeconds, 1500);

  const paused = buildFocusStatus({
    kind: 'break',
    totalMs: 5 * 60 * 1000,
    endAt: 0,
    pausedRemainingMs: 120_000
  }, 9_999_999);
  assert.equal(paused.active, true);
  assert.equal(paused.paused, true);
  assert.equal(paused.kind, 'break');
  assert.equal(paused.remainingSeconds, 120);
});

test('local ideas support saving, marking synced, and deleting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chimtu-test-'));
  try {
    const file = path.join(dir, 'chimtu-ideas.json');
    const first = saveLocalIdea(file, 'First idea', { synced: false, occurredAt: '2026-11-29T10:00:00.000Z' });
    const second = saveLocalIdea(file, 'Second idea', { synced: true, occurredAt: '2026-11-29T10:05:00.000Z' });

    markIdeasSynced(file, [first.id]);
    let stored = loadLocalIdeas(file);
    assert.equal(stored.length, 2);
    assert.equal(stored[0].synced, true);

    stored = deleteLocalIdea(file, second.id);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].idea, 'First idea');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ChimtuWebhook parseEvent script handles 25m/50m focus and ideas and rejects bad payloads', () => {
  const flowPath = path.join(__dirname, '..', 'ChimtuCloudBrain', 'ChimtuWebhook', 'ChimtuWebhook.flow');
  const flow = JSON.parse(fs.readFileSync(flowPath, 'utf8'));
  const parseNode = flow.nodes.find((n) => n.id === 'parseEvent');
  assert.ok(parseNode);

  const runParse = (requestBody) => {
    const fn = new Function('$vars', parseNode.inputs.script);
    return fn({ start: { output: { request_body: requestBody } } });
  };

  const ideaOut = runParse(JSON.stringify({
    event: 'idea-pitched',
    occurredAt: '2026-11-29T09:00:00.000Z',
    payload: { idea: 'Stretch every hour' }
  }));
  assert.deepEqual(ideaOut, {
    eventType: 'idea-pitched',
    occurredAt: '2026-11-29T09:00:00.000Z',
    focusMinutes: 0,
    ideaText: 'Stretch every hour'
  });

  const deepWorkOut = runParse(JSON.stringify({
    event: 'focus-complete',
    occurredAt: '2026-11-29T09:50:00.000Z',
    payload: { minutes: 50 }
  }));
  assert.deepEqual(deepWorkOut, {
    eventType: 'focus-complete',
    occurredAt: '2026-11-29T09:50:00.000Z',
    focusMinutes: 50,
    ideaText: ''
  });

  assert.throws(() => runParse('{bad json'), /Invalid JSON payload/);
  assert.throws(() => runParse(JSON.stringify({ event: 'other' })), /Unsupported or missing/);
  assert.throws(() => runParse(JSON.stringify({ event: 'idea-pitched', payload: {} })), /Missing idea text/);
});
