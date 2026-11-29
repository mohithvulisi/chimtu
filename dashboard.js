const statSessions = document.getElementById('stat-sessions');
const statMinutes = document.getElementById('stat-minutes');
const statStreak = document.getElementById('stat-streak');
const goalFill = document.getElementById('goal-fill');
const timerControls = document.getElementById('timer-controls');
const ideasList = document.getElementById('ideas-list');
const syncAllBtn = document.getElementById('sync-all');
const syncStatus = document.getElementById('sync-status');

const goalInput = document.getElementById('goal-input');
const soundToggle = document.getElementById('sound-toggle');
const wellnessToggle = document.getElementById('wellness-toggle');
const pepToggle = document.getElementById('pep-toggle');
const roamToggle = document.getElementById('roam-toggle');
const dndToggle = document.getElementById('dnd-toggle');

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderTimerControls(focus) {
  timerControls.replaceChildren();
  const makeBtn = (label, cls, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (cls) btn.className = cls;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    timerControls.appendChild(btn);
  };

  if (!focus?.active) {
    makeBtn('Start 25m Focus', 'primary', () => window.chimtu.startTimer(25, 'focus'));
    makeBtn('Start 50m Deep Work', '', () => window.chimtu.startTimer(50, 'focus'));
    makeBtn('5m Break', '', () => window.chimtu.startTimer(5, 'break'));
    return;
  }

  if (focus.paused) {
    makeBtn('Resume Timer', 'primary', () => window.chimtu.resumeTimer());
  } else {
    makeBtn('Pause Timer', 'primary', () => window.chimtu.pauseTimer());
  }
  makeBtn('Cancel Timer', 'danger', () => window.chimtu.cancelTimer());
}

function renderIdeas(ideas, cloudConfigured) {
  ideasList.replaceChildren();
  const unsyncedCount = ideas.filter((i) => !i.synced).length;
  syncAllBtn.disabled = !cloudConfigured || unsyncedCount === 0;
  syncAllBtn.title = cloudConfigured
    ? `${unsyncedCount} note(s) waiting to sync`
    : 'Set UIPATH_FLOW_WEBHOOK_URL and UIPATH_FLOW_API_KEY to enable cloud sync';

  if (ideas.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No notes yet. Right-click Chimtu -> Pitch an idea to save one.';
    ideasList.appendChild(empty);
    return;
  }

  for (const item of ideas) {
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

function render(snapshot) {
  if (!snapshot) return;
  const { stats, ideas, settings, focus, cloudConfigured } = snapshot;

  statSessions.textContent = `${stats.todaySessions} / ${stats.dailyGoalSessions}`;
  statMinutes.textContent = `${stats.todayMinutes}m`;
  statStreak.textContent = `${stats.streakDays}d`;

  const pct = Math.min(100, Math.round((stats.todaySessions / Math.max(1, stats.dailyGoalSessions)) * 100));
  goalFill.style.width = `${pct}%`;

  renderTimerControls(focus);
  renderIdeas(ideas, cloudConfigured);

  goalInput.value = String(settings.dailyGoalSessions);
  soundToggle.checked = Boolean(settings.soundEnabled);
  wellnessToggle.checked = Boolean(settings.wellnessReminders);
  pepToggle.checked = Boolean(settings.pepTalksEnabled);
  roamToggle.checked = Boolean(settings.roamingEnabled);
  dndToggle.checked = Boolean(settings.dnd);
}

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
dndToggle.addEventListener('change', () => {
  void window.chimtu.updateSettings({ dnd: dndToggle.checked });
});

window.chimtu.onDashboardUpdated(render);
void window.chimtu.getDashboardData().then(render);
