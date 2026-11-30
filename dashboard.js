const statSessions = document.getElementById('stat-sessions');
const statMinutes = document.getElementById('stat-minutes');
const statStreak = document.getElementById('stat-streak');
const rankPill = document.getElementById('rank-pill');
const goalFill = document.getElementById('goal-fill');
const liveTimer = document.getElementById('live-timer');
const liveTimerText = document.getElementById('live-timer-text');
const liveTimerTask = document.getElementById('live-timer-task');
const taskRow = document.getElementById('task-row');
const taskInput = document.getElementById('task-input');
const timerControls = document.getElementById('timer-controls');
const weeklyChart = document.getElementById('weekly-chart');
const quickIdeaForm = document.getElementById('quick-idea-form');
const quickIdeaInput = document.getElementById('quick-idea-input');
const ideasFilter = document.getElementById('ideas-filter');
const ideasList = document.getElementById('ideas-list');
const syncAllBtn = document.getElementById('sync-all');
const syncStatus = document.getElementById('sync-status');

const goalInput = document.getElementById('goal-input');
const soundToggle = document.getElementById('sound-toggle');
const wellnessToggle = document.getElementById('wellness-toggle');
const pepToggle = document.getElementById('pep-toggle');
const roamToggle = document.getElementById('roam-toggle');
const autoBreakToggle = document.getElementById('auto-break-toggle');
const taskRemindersToggle = document.getElementById('task-reminders-toggle');
const dndToggle = document.getElementById('dnd-toggle');

const tasksAddForm = document.getElementById('tasks-add-form');
const tasksNewTitle = document.getElementById('tasks-new-title');
const tasksNewMins = document.getElementById('tasks-new-mins');
const tasksNewTime = document.getElementById('tasks-new-time');
const tasksList = document.getElementById('tasks-list');
const tasksStatus = document.getElementById('tasks-status');

const agentLog = document.getElementById('agent-log');
const agentForm = document.getElementById('agent-form');
const agentInput = document.getElementById('agent-input');
const agentClearBtn = document.getElementById('agent-clear');
const agentProviderSelect = document.getElementById('agent-provider-select');
const ollamaModelRow = document.getElementById('ollama-model-row');
const ollamaModelInput = document.getElementById('ollama-model-input');

let lastSnapshot = null;
let liveTimerInterval;
let customMinutesValue = 15;

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function cleanIpcError(err, fallback) {
  const raw = String(err?.message || '');
  const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim();
  return cleaned || fallback;
}

function formatCountdown(remainingSeconds) {
  const total = Math.max(0, Math.round(Number(remainingSeconds) || 0));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function renderLiveTimer(focus) {
  if (!focus?.active) {
    liveTimer.classList.remove('show', 'break', 'paused');
    clearInterval(liveTimerInterval);
    liveTimerInterval = undefined;
    return;
  }
  const label = focus.paused ? 'PAUSED' : focus.kind === 'break' ? 'BREAK' : 'FOCUS';
  liveTimerText.textContent = `${label} ${formatCountdown(focus.remainingSeconds)}`;
  liveTimerTask.textContent = focus.task || '';
  liveTimer.classList.toggle('break', focus.kind === 'break' && !focus.paused);
  liveTimer.classList.toggle('paused', focus.paused);
  liveTimer.classList.add('show');

  if (!focus.paused && !liveTimerInterval) {
    liveTimerInterval = setInterval(async () => {
      const nextFocus = await window.chimtu.focusStatus();
      renderLiveTimer(nextFocus);
      if (!nextFocus?.active) {
        const nextSnap = await window.chimtu.getDashboardData();
        render(nextSnap);
      }
    }, 1000);
  } else if (focus.paused && liveTimerInterval) {
    clearInterval(liveTimerInterval);
    liveTimerInterval = undefined;
  }
}

function renderTimerControls(focus) {
  timerControls.replaceChildren();
  taskRow.style.display = focus?.active ? 'none' : 'flex';

  const makeBtn = (label, cls, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (cls) btn.className = cls;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    timerControls.appendChild(btn);
  };

  if (!focus?.active) {
    const startWithTask = (mins, kind) => window.chimtu.startTimer(mins, kind, taskInput.value);
    makeBtn('Start 25m Focus', 'primary', () => startWithTask(25, 'focus'));
    makeBtn('Start 50m Deep Work', '', () => startWithTask(50, 'focus'));
    makeBtn('5m Break', '', () => window.chimtu.startTimer(5, 'break'));

    const customWrap = document.createElement('div');
    customWrap.className = 'row';
    const customInput = document.createElement('input');
    customInput.type = 'number';
    customInput.min = '1';
    customInput.max = '180';
    customInput.className = 'custom-mins';
    customInput.value = String(customMinutesValue);
    customInput.title = 'Custom focus minutes';
    customInput.addEventListener('change', () => {
      const parsed = Math.min(180, Math.max(1, Math.round(Number(customInput.value) || 15)));
      customMinutesValue = parsed;
      customInput.value = String(parsed);
    });
    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.textContent = 'Custom';
    customBtn.addEventListener('click', () => {
      const parsed = Math.min(180, Math.max(1, Math.round(Number(customInput.value) || 15)));
      customMinutesValue = parsed;
      void startWithTask(parsed, 'focus');
    });
    customWrap.append(customInput, customBtn);
    timerControls.appendChild(customWrap);
    return;
  }

  if (focus.paused) {
    makeBtn('Resume Timer', 'primary', () => window.chimtu.resumeTimer());
  } else {
    makeBtn('Pause Timer', 'primary', () => window.chimtu.pauseTimer());
  }
  makeBtn('Cancel Timer', 'danger', () => window.chimtu.cancelTimer());
}

function renderWeeklyChart(weeklyHistory = []) {
  weeklyChart.replaceChildren();
  const maxMinutes = Math.max(25, ...weeklyHistory.map((d) => Number(d.minutes) || 0));

  weeklyHistory.forEach((day, idx) => {
    const col = document.createElement('div');
    col.className = 'week-col';
    col.title = `${day.key}: ${day.sessions} session(s), ${day.minutes}m`;

    const wrap = document.createElement('div');
    wrap.className = 'week-bar-wrap';

    const bar = document.createElement('div');
    bar.className = `week-bar${idx === weeklyHistory.length - 1 ? ' today' : ''}`;
    const pct = day.minutes > 0 ? Math.max(8, Math.round((day.minutes / maxMinutes) * 100)) : 2;
    bar.style.height = `${pct}%`;

    const label = document.createElement('span');
    label.className = 'week-label';
    label.textContent = day.label;

    wrap.appendChild(bar);
    col.append(wrap, label);
    weeklyChart.appendChild(col);
  });
}

function renderIdeas(ideas, cloudConfigured) {
  ideasList.replaceChildren();
  const unsyncedCount = ideas.filter((i) => !i.synced).length;
  syncAllBtn.disabled = !cloudConfigured || unsyncedCount === 0;
  syncAllBtn.title = cloudConfigured
    ? `${unsyncedCount} note(s) waiting to sync`
    : 'Set UIPATH_FLOW_WEBHOOK_URL and UIPATH_FLOW_API_KEY to enable cloud sync';

  const query = String(ideasFilter.value || '').trim().toLowerCase();
  const visibleIdeas = query
    ? ideas.filter((item) => item.idea.toLowerCase().includes(query))
    : ideas;

  if (visibleIdeas.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = ideas.length === 0
      ? 'No notes yet. Save one above or right-click Chimtu -> Pitch an idea.'
      : 'No notes match your filter.';
    ideasList.appendChild(empty);
    return;
  }

  for (const item of visibleIdeas) {
    const card = document.createElement('div');
    card.className = 'idea-item';

    const text = document.createElement('div');
    text.className = 'idea-text';
    text.textContent = item.idea;

    const meta = document.createElement('div');
    meta.className = 'idea-meta';

    const left = document.createElement('div');
    left.className = 'row';
    const badge = document.createElement('span');
    badge.className = `badge ${item.synced ? 'synced' : 'local'}`;
    badge.textContent = item.synced ? 'Synced' : 'Local';
    const ts = document.createElement('span');
    ts.textContent = formatDate(item.occurredAt);
    left.append(badge, ts);

    const actions = document.createElement('div');
    actions.className = 'row';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(item.idea);
        syncStatus.textContent = 'Copied note to clipboard.';
      } catch {
        syncStatus.textContent = 'Clipboard copy unavailable.';
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const next = await window.chimtu.deleteIdea(item.id);
      render(next);
    });

    actions.append(copyBtn, delBtn);
    meta.append(left, actions);
    card.append(text, meta);
    ideasList.appendChild(card);
  }
}

function renderTasks(tasksSnap) {
  if (!tasksSnap) return;
  tasksList.replaceChildren();
  const tasks = tasksSnap.tasks || [];
  if (tasks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No pending tasks yet. Add one above to track its countdown!';
    tasksList.appendChild(empty);
    return;
  }

  for (const task of tasks) {
    const item = document.createElement('div');
    item.className = `task-item${task.pinned ? ' pinned' : ''}`;

    const head = document.createElement('div');
    head.className = 'task-head';

    const title = document.createElement('div');
    title.className = 'task-title';
    title.textContent = task.title;

    const timingBadge = document.createElement('span');
    const timing = task.timing || { hasDue: false, label: 'No due time' };
    timingBadge.className = `badge ${timing.overdue ? 'overdue' : timing.urgent ? 'urgent' : timing.hasDue ? 'synced' : 'local'}`;
    timingBadge.textContent = timing.label;
    head.append(title, timingBadge);

    const actions = document.createElement('div');
    actions.className = 'row';

    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = `mini-btn${task.pinned ? ' primary' : ''}`;
    pinBtn.textContent = task.pinned ? 'Pinned' : 'Watch';
    pinBtn.addEventListener('click', async () => {
      const res = await window.chimtu.pinTask(task.id);
      render(res.snapshot);
    });

    const customMinInput = document.createElement('input');
    customMinInput.type = 'number';
    customMinInput.min = '1';
    customMinInput.max = '1440';
    customMinInput.placeholder = 'mins';
    customMinInput.style.width = '54px';
    customMinInput.title = 'Type minutes from now';

    const setMinBtn = document.createElement('button');
    setMinBtn.type = 'button';
    setMinBtn.className = 'mini-btn';
    setMinBtn.textContent = 'Set';
    const applyCustomDeadline = async () => {
      const mins = Number(customMinInput.value);
      if (!Number.isFinite(mins) || mins <= 0) {
        tasksStatus.textContent = 'Type a valid number of minutes (e.g. 12).';
        customMinInput.focus();
        return;
      }
      const clamped = Math.min(1440, Math.max(1, Math.round(mins)));
      const targetAt = new Date(Date.now() + clamped * 60 * 1000).toISOString();
      const res = await window.chimtu.setTaskDeadline(task.id, targetAt);
      render(res.snapshot);
      tasksStatus.textContent = `Reminder set for "${task.title}" in ${clamped}m.`;
    };
    setMinBtn.addEventListener('click', () => { void applyCustomDeadline(); });
    customMinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void applyCustomDeadline();
      }
    });

    const focusBtn = document.createElement('button');
    focusBtn.type = 'button';
    focusBtn.className = 'mini-btn';
    focusBtn.textContent = '25m Focus';
    focusBtn.addEventListener('click', () => {
      void window.chimtu.startTimer(25, 'focus', task.title);
    });

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'mini-btn primary';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', async () => {
      doneBtn.disabled = true;
      try {
        const res = await window.chimtu.completeTask(task.id);
        render(res.snapshot);
        tasksStatus.textContent = `Completed "${task.title}".`;
      } catch (err) {
        tasksStatus.textContent = cleanIpcError(err, 'Could not complete task.');
      }
    });

    actions.append(pinBtn, customMinInput, setMinBtn, focusBtn, doneBtn);
    item.append(head, actions);
    tasksList.appendChild(item);
  }
}

function render(snapshot) {
  if (!snapshot) return;
  lastSnapshot = snapshot;
  const { stats, weeklyHistory, gymRank, ideas, settings, focus, tasks, cloudConfigured } = snapshot;

  statSessions.textContent = `${stats.todaySessions} / ${stats.dailyGoalSessions}`;
  statMinutes.textContent = `${stats.todayMinutes}m`;
  statStreak.textContent = `${stats.streakDays}d`;

  if (gymRank) {
    rankPill.textContent = `Rank: ${gymRank.title}`;
    rankPill.title = gymRank.nextTitle
      ? `${gymRank.pointsToNext} pt(s) to ${gymRank.nextTitle}`
      : 'Max gym rank reached!';
  }

  const pct = Math.min(100, Math.round((stats.todaySessions / Math.max(1, stats.dailyGoalSessions)) * 100));
  goalFill.style.width = `${pct}%`;

  renderLiveTimer(focus);
  renderTimerControls(focus);
  renderWeeklyChart(weeklyHistory);
  renderAgentHistory(snapshot.agentHistory || []);
  renderTasks(tasks);
  renderIdeas(ideas, cloudConfigured);

  goalInput.value = String(settings.dailyGoalSessions);
  soundToggle.checked = Boolean(settings.soundEnabled);
  wellnessToggle.checked = Boolean(settings.wellnessReminders);
  pepToggle.checked = Boolean(settings.pepTalksEnabled);
  roamToggle.checked = Boolean(settings.roamingEnabled);
  autoBreakToggle.checked = Boolean(settings.autoCycleBreak);
  taskRemindersToggle.checked = Boolean(settings.taskReminders);
  dndToggle.checked = Boolean(settings.dnd);
  agentProviderSelect.value = settings.agentProvider || 'local';
  ollamaModelInput.value = settings.ollamaModel || 'llama3.2';
  ollamaModelRow.style.display = agentProviderSelect.value === 'ollama' ? 'flex' : 'none';
}

function renderAgentHistory(history = []) {
  agentLog.replaceChildren();
  if (!history.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Ask Chimtu anything—e.g. "focus 25m on auth", "add task review PR in 1h", or "status".';
    agentLog.appendChild(empty);
    return;
  }

  for (const turn of history) {
    const item = document.createElement('div');
    item.className = `agent-msg ${turn.role === 'user' ? 'user' : 'assistant'}`;
    item.textContent = turn.text;

    if (turn.role !== 'user' && (turn.provider || (turn.actions && turn.actions.length))) {
      const meta = document.createElement('div');
      meta.className = 'agent-msg-meta';
      if (turn.actions?.length) {
        for (const act of turn.actions) {
          const badge = document.createElement('span');
          badge.className = 'badge synced';
          badge.textContent = `✓ ${act}`;
          meta.appendChild(badge);
        }
      }
      if (turn.provider) {
        const prov = document.createElement('span');
        prov.textContent = turn.provider;
        meta.appendChild(prov);
      }
      item.appendChild(meta);
    }
    agentLog.appendChild(item);
  }
  agentLog.scrollTop = agentLog.scrollHeight;
}

quickIdeaForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitBtn = quickIdeaForm.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try {
    const res = await window.chimtu.pitchIdea(quickIdeaInput.value);
    syncStatus.textContent = res.message;
    if (res.ok) {
      quickIdeaInput.value = '';
      const next = await window.chimtu.getDashboardData();
      render(next);
    }
  } catch {
    syncStatus.textContent = 'Could not save note. Please try again.';
  } finally {
    submitBtn.disabled = false;
  }
});

ideasFilter.addEventListener('input', () => {
  if (lastSnapshot) renderIdeas(lastSnapshot.ideas, lastSnapshot.cloudConfigured);
});

syncAllBtn.addEventListener('click', async () => {
  syncAllBtn.disabled = true;
  syncStatus.textContent = 'Syncing pending notes to UiPath...';
  try {
    const res = await window.chimtu.retrySyncIdeas();
    render(res.snapshot);
    syncStatus.textContent = `Synced ${res.synced} of ${res.attempted} pending note(s).`;
  } catch {
    syncStatus.textContent = 'Sync failed. Check your UiPath configuration.';
  }
});

goalInput.addEventListener('change', () => {
  void window.chimtu.updateSettings({ dailyGoalSessions: Number(goalInput.value) });
});
soundToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ soundEnabled: soundToggle.checked });
});
wellnessToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ wellnessReminders: wellnessToggle.checked });
});
pepToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ pepTalksEnabled: pepToggle.checked });
});
roamToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ roamingEnabled: roamToggle.checked });
});
autoBreakToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ autoCycleBreak: autoBreakToggle.checked });
});
taskRemindersToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ taskReminders: taskRemindersToggle.checked });
});
dndToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ dnd: dndToggle.checked });
});
agentProviderSelect.addEventListener('change', () => {
  ollamaModelRow.style.display = agentProviderSelect.value === 'ollama' ? 'flex' : 'none';
  void window.chimtu.updateSettings({ agentProvider: agentProviderSelect.value });
});
ollamaModelInput.addEventListener('change', () => {
  void window.chimtu.updateSettings({ ollamaModel: ollamaModelInput.value.trim() || 'llama3.2' });
});

async function submitAgentPrompt(text) {
  const prompt = String(text || '').trim();
  if (!prompt) return;
  const btn = agentForm.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const res = await window.chimtu.askAgent(prompt);
    if (res?.snapshot) render(res.snapshot);
    if (res?.ok) agentInput.value = '';
  } finally {
    btn.disabled = false;
    agentInput.focus();
  }
}

agentForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void submitAgentPrompt(agentInput.value);
});

agentClearBtn.addEventListener('click', async () => {
  const res = await window.chimtu.clearAgentHistory();
  if (res?.snapshot) render(res.snapshot);
});

for (const chip of document.querySelectorAll('[data-agent-prompt]')) {
  chip.addEventListener('click', () => {
    void submitAgentPrompt(chip.getAttribute('data-agent-prompt'));
  });
}

window.chimtu.onFocusAgentInput(() => {
  agentInput.focus();
});

tasksAddForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitBtn = tasksAddForm.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  try {
    const rawMins = tasksNewMins.value.trim();
    const clockTime = tasksNewTime.value.trim();
    const parsedMins = rawMins ? Math.min(1440, Math.max(1, Math.round(Number(rawMins)))) : null;
    if (rawMins && (!Number.isFinite(Number(rawMins)) || Number(rawMins) <= 0)) {
      tasksStatus.textContent = 'Enter a positive number of minutes (or pick a clock time).';
      tasksNewMins.focus();
      return;
    }
    const res = await window.chimtu.addTask({
      title: tasksNewTitle.value,
      minutesFromNow: parsedMins,
      clockTime: clockTime || null
    });
    tasksNewTitle.value = '';
    tasksNewMins.value = '';
    tasksNewTime.value = '';
    render(res.snapshot);
    tasksStatus.textContent = clockTime
      ? `Task saved for ${clockTime}!`
      : parsedMins
        ? `Task saved with ${parsedMins}m reminder!`
        : 'Task saved!';
  } catch (err) {
    tasksStatus.textContent = cleanIpcError(err, 'Could not add task.');
  } finally {
    submitBtn.disabled = false;
  }
});

window.chimtu.onDashboardUpdated(render);
void window.chimtu.getDashboardData().then(render);
