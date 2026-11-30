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
} = require('../lib/chimtu-core');
const {
  planLocalAgentTurn,
  evaluateAgentCheckIn,
  loadAgentHistory,
  appendAgentTurn,
  clearAgentHistory
} = require('../lib/chimtu-agent');

test('WINDOW_SIZE is micro 80x92 and normalizeSettings clamps goal and preserves defaults', () => {
  assert.deepEqual(WINDOW_SIZE, { width: 80, height: 92 });
  assert.deepEqual(normalizeSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ dailyGoalSessions: 50, dnd: true, soundEnabled: false, roamingEnabled: false, autoCycleBreak: true, taskReminders: false, agentProvider: 'ollama', ollamaModel: 'qwen2.5' }), {
    dailyGoalSessions: 20,
    soundEnabled: false,
    wellnessReminders: true,
    pepTalksEnabled: true,
    roamingEnabled: false,
    autoCycleBreak: true,
    taskReminders: false,
    dnd: true,
    agentProvider: 'ollama',
    ollamaModel: 'qwen2.5'
  });
  assert.equal(normalizeSettings({ dailyGoalSessions: -3 }).dailyGoalSessions, 1);
  assert.equal(normalizeSettings({ agentProvider: 'invalid' }).agentProvider, 'local');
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

test('computeWeeklyHistory and computeGymRank summarize trailing 7 days and progression tiers', () => {
  const day1 = new Date(2026, 10, 27, 10, 0, 0);
  const day3 = new Date(2026, 10, 29, 12, 0, 0);
  let stats = recordCompletedSession({ days: {} }, 25, day1);
  stats = recordCompletedSession(stats, 50, day3);

  const history = computeWeeklyHistory(stats, 7, day3);
  assert.equal(history.length, 7);
  assert.equal(history[6].key, '2026-11-29');
  assert.equal(history[6].minutes, 50);
  assert.equal(history[4].minutes, 25);

  const warmup = computeGymRank({ totalSessions: 0, streakDays: 0, todaySessions: 0, dailyGoalSessions: 4 });
  assert.equal(warmup.tier, 'warmup');
  assert.equal(warmup.flair, '');

  const beast = computeGymRank({ totalSessions: 10, streakDays: 3, todaySessions: 4, dailyGoalSessions: 4 });
  assert.equal(beast.tier, 'beast');
  assert.equal(beast.flair, 'rank-champ');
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

test('formatDurationCompact and buildFocusStatus include task label', () => {
  assert.equal(formatDurationCompact(125), '2:05');
  const status = buildFocusStatus({
    kind: 'focus',
    task: 'Refactor API',
    totalMs: 25 * 60 * 1000,
    endAt: 2_000_000,
    pausedRemainingMs: null
  }, 1_500_000);
  assert.equal(status.task, 'Refactor API');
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

  // When both a non-fullscreen window and a fullscreen window exist, and the non-fullscreen window is on top, pickWanderTarget prioritizes it.
  const prioritized = pickWanderTarget({
    currentPos: { x: 100, y: floorY },
    windows: [fullWin, normalWin],
    workArea,
    windowSize: WINDOW_SIZE,
    rng: () => 0.1
  });
  assert.equal(prioritized.mode, 'perch');
  assert.equal(prioritized.title, 'Terminal');

  // When the fullscreen window is active / stacked on top of the non-fullscreen window, Chimtu climbs the fullscreen corners.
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
  assert.deepEqual(boxToBox.waypoints.map((w) => w.animation), ['long-jump']);

  const picked = pickWanderTarget({
    currentPos: curOnLow,
    windows: [lowBox, highBox],
    workArea,
    windowSize: WINDOW_SIZE,
    perchedWin: lowBox,
    rng: () => 0.1
  });
  assert.equal(picked.title, 'High Box');
});

test('task time remaining and reminder thresholds alert once per tier', () => {
  const now = new Date(2026, 10, 29, 14, 0, 0).getTime();
  const dateOnlyDue = { id: 't1', title: 'Write docs', due: '2026-11-29T00:00:00.000Z' };
  const eod = new Date(2026, 10, 29, 23, 59, 59, 999).getTime();
  assert.equal(parseTaskDueMs(dateOnlyDue), eod);

  const soonTask = { id: 't2', title: 'Ship build', targetAt: new Date(now + 12 * 60 * 1000).toISOString() };
  const timing = computeTaskTimeRemaining(soonTask, now);
  assert.equal(timing.hasDue, true);
  assert.equal(timing.urgent, true);
  assert.equal(timing.overdue, false);
  assert.equal(timing.label, '12m left');
  assert.equal(formatTimeRemaining(-10 * 60 * 1000), 'Overdue 10m');

  const firstAlert = evaluateTaskReminder(soonTask, {}, now);
  assert.equal(firstAlert.tier, '15m');
  assert.match(firstAlert.message, /12m left/);

  const repeated = evaluateTaskReminder(soonTask, firstAlert.nextState, now + 60_000);
  assert.equal(repeated, null);

  const fiveMinAlert = evaluateTaskReminder(soonTask, firstAlert.nextState, now + 8 * 60 * 1000);
  assert.equal(fiveMinAlert.tier, '5m');
});

test('local task store supports adding, pinning, updating deadlines, and completing tasks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chimtu-local-tasks-'));
  try {
    const storeFile = path.join(dir, 'chimtu-tasks.json');
    const now = new Date(2026, 10, 29, 15, 0, 0).getTime();

    let snap = addLocalTask(storeFile, { title: 'Finish slide deck', minutesFromNow: 30 }, now);
    assert.equal(snap.tasks.length, 1);
    assert.equal(snap.tasks[0].pinned, true);
    assert.equal(snap.watchedTask.title, 'Finish slide deck');
    assert.equal(snap.watchedTask.timing.urgent, true);

    snap = addLocalTask(storeFile, { title: 'Review PR', minutesFromNow: 90 }, now);
    assert.equal(snap.tasks.length, 2);
    const secondId = snap.tasks[1].id;

    snap = pinLocalTask(storeFile, secondId, now);
    assert.equal(snap.watchedTask.id, secondId);

    snap = setLocalTaskDeadline(storeFile, secondId, new Date(now + 10 * 60 * 1000).toISOString(), now);
    assert.equal(snap.watchedTask.timing.label, '10m left');

    const sameDayTarget = resolveClockTimeTarget('16:30', now);
    assert.equal(new Date(sameDayTarget).getDate(), 29);
    assert.equal(new Date(sameDayTarget).getHours(), 16);

    const nextDayTarget = resolveClockTimeTarget('14:00', now);
    assert.equal(new Date(nextDayTarget).getDate(), 30);

    snap = completeLocalTask(storeFile, secondId, now);
    assert.equal(snap.tasks.length, 1);
    assert.equal(getTasksSnapshot(storeFile, now).watchedTask.title, 'Finish slide deck');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('planLocalAgentTurn plans focus timers, tasks, notes, compound commands, and status at zero cost', () => {
  const now = new Date(2026, 10, 30, 12, 0, 0);
  const ctx = {
    stats: { todaySessions: 2, dailyGoalSessions: 4, todayMinutes: 50, streakDays: 3 },
    gymRank: { title: 'Pumped' },
    focus: { active: false },
    tasks: { pending: [{ id: 't1', title: 'Review PR', timing: { label: '20m left' } }], watchedTask: { id: 't1', title: 'Review PR', timing: { label: '20m left' } } },
    ideas: [{ id: 'i1', idea: 'Cache agent prompt templates' }]
  };

  const focusRes = planLocalAgentTurn('focus 25m on auth refactor', ctx, now);
  assert.equal(focusRes.provider, 'local-agent');
  assert.equal(focusRes.animation, 'focused');
  assert.deepEqual(focusRes.actions, [{ type: 'start_timer', minutes: 25, kind: 'focus', task: 'auth refactor' }]);

  const taskRes = planLocalAgentTurn('add task deploy build in 45m and pin it', ctx, now);
  assert.equal(taskRes.actions[0].type, 'add_task');
  assert.equal(taskRes.actions[0].title, 'deploy build');
  assert.equal(taskRes.actions[0].pin, true);
  assert.ok(taskRes.actions[0].targetAt);

  const noteRes = planLocalAgentTurn('note: switch webhook to async queue', ctx, now);
  assert.deepEqual(noteRes.actions, [{ type: 'save_idea', idea: 'switch webhook to async queue' }]);

  const compoundRes = planLocalAgentTurn('do pushups and start 5m break', ctx, now);
  assert.equal(compoundRes.actions.length, 2);
  assert.equal(compoundRes.actions[0].type, 'pet_action');
  assert.equal(compoundRes.actions[1].type, 'start_timer');
  assert.equal(compoundRes.actions[1].kind, 'break');

  const statusRes = planLocalAgentTurn('how am I doing?', ctx, now);
  assert.match(statusRes.reply, /2\/4 sessions/);
  assert.match(statusRes.reply, /Pumped/);

  const pushupsRes = planLocalAgentTurn('push-ups', ctx, now);
  assert.deepEqual(pushupsRes.actions, [{ type: 'pet_action', animation: 'pushups' }]);

  const noteBreakRes = planLocalAgentTurn('note: take a break', ctx, now);
  assert.deepEqual(noteBreakRes.actions, [{ type: 'save_idea', idea: 'take a break' }]);

  const taskFocusRes = planLocalAgentTurn('add task focus on auth in 30m', ctx, now);
  assert.equal(taskFocusRes.actions[0].type, 'add_task');
  assert.equal(taskFocusRes.actions[0].title, 'focus on auth');

  const questionRes = planLocalAgentTurn('what should I focus on next?', ctx, now);
  assert.deepEqual(questionRes.actions, []);
  assert.match(questionRes.reply, /Review PR/);

  const plainFocusRes = planLocalAgentTurn('focus for 25m', ctx, now);
  assert.deepEqual(plainFocusRes.actions, [{ type: 'start_timer', minutes: 25, kind: 'focus', task: '' }]);

  const compoundTakeRes = planLocalAgentTurn('do pushups and take a 5m break', ctx, now);
  assert.equal(compoundTakeRes.actions.length, 2);
  assert.equal(compoundTakeRes.actions[0].type, 'pet_action');
  assert.equal(compoundTakeRes.actions[1].type, 'start_timer');
  assert.equal(compoundTakeRes.actions[1].kind, 'break');
});

test('evaluateAgentCheckIn and agent history store work cleanly', () => {
  const now = new Date(2026, 10, 30, 12, 0, 0);
  const goalHit = evaluateAgentCheckIn(
    {
      stats: { todaySessions: 4, dailyGoalSessions: 4, dateKey: '2026-11-30' },
      tasks: {},
      settings: { dnd: false },
      sleeping: false
    },
    {},
    now
  );
  assert.equal(goalHit.animation, 'cheering');
  assert.equal(evaluateAgentCheckIn(
    { stats: { todaySessions: 4, dailyGoalSessions: 4, dateKey: '2026-11-30' }, tasks: {}, settings: { dnd: false }, sleeping: false },
    goalHit.nextState,
    now
  ), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chimtu-agent-history-'));
  try {
    const file = path.join(dir, 'agent.json');
    appendAgentTurn(file, { role: 'user', text: 'status' });
    appendAgentTurn(file, { role: 'assistant', text: 'Looking strong!', actions: ['Flex'] });
    const loaded = loadAgentHistory(file);
    assert.equal(loaded.length, 2);
    assert.equal(loaded[1].actions[0], 'Flex');
    clearAgentHistory(file);
    assert.deepEqual(loadAgentHistory(file), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
