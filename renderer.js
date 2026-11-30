const pet = document.getElementById('pet');
const petCanvas = document.getElementById('pet-canvas');
const bubble = document.getElementById('bubble');
const pitch = document.getElementById('pitch');
const idea = document.getElementById('idea');
const dndPill = document.getElementById('dnd-pill');
const taskPill = document.getElementById('task-pill');
const taskPillTitle = document.getElementById('task-pill-title');
const taskPillTime = document.getElementById('task-pill-time');
const taskSnoozeBtn = document.getElementById('task-snooze');
const taskDoneBtn = document.getElementById('task-done');
const focusBadge = document.getElementById('focus-badge');
const focusBadgeText = document.getElementById('focus-badge-text');
const focusTask = document.getElementById('focus-task');
const focusProgressBar = document.getElementById('focus-progress-bar');

const lines = [
  'One more rep. You have got this!',
  'Small steps build strong habits.',
  'Focus now, celebrate later.',
  'Your future self is cheering.',
  'Breathe in. Lock in. Lift on.',
  'Discipline is your superpower.'
];

const POKE_LINES = [
  'Hup! Ready for another set!',
  'Spotter check: posture good?',
  'Light weight, baby!',
  'Keep stacking those reps!'
];

const THUD_LINES = [
  'THUD! Sorry, floor!',
  '9.8 m/s^2 — still lighter than leg day.',
  'Cracked the taskbar! My bad.',
  'Heavy gains! Floor survived.'
];

const MOTION_CLASSES = [
  'walking',
  'climbing',
  'jumping',
  'dropping',
  'sitting',
  'corner-cling',
  'thud',
  'focused',
  'flexing',
  'working-out',
  'pushups',
  'shadowbox',
  'hydrating',
  'stretching',
  'sleeping',
  'cheering'
];

const RANK_CLASSES = ['rank-gold', 'rank-champ'];

let bubbleTimeout;
let actionAnimTimeout;
let hoverTimer;
let badgeTimer;
let clickReactionTimer;
let throbLaunchTimer;
let taskPillTimer;
let watchedTask = null;
let chimtu3D = null;
let currentMotionState = 'idle';
let currentFacingLeft;
let currentRankFlair = '';
let lastStatus = { active: false, paused: false, kind: 'focus', task: '', remainingSeconds: 0, progress: 0 };
let currentSettings = { pepTalksEnabled: true, dnd: false, soundEnabled: true, roamingEnabled: true };

void import('./lib/chimtu-3d.mjs')
  .then(({ createChimtu3D }) => {
    chimtu3D = createChimtu3D(petCanvas);
    chimtu3D.setState(currentMotionState, currentFacingLeft);
    chimtu3D.setRankFlair(currentRankFlair);
  })
  .catch((err) => {
    console.error('Failed to initialize 3D Chimtu:', err);
  });

function clearMotionClasses(keep = []) {
  for (const cls of MOTION_CLASSES) {
    if (!keep.includes(cls)) pet.classList.remove(cls);
  }
}

function setMotionState(state, facingLeft) {
  clearMotionClasses();
  currentMotionState = state && MOTION_CLASSES.includes(state) ? state : 'idle';
  if (typeof facingLeft === 'boolean') {
    currentFacingLeft = facingLeft;
    pet.classList.toggle('facing-left', facingLeft);
  }
  if (currentMotionState !== 'idle') {
    pet.classList.add(currentMotionState);
  }
  chimtu3D?.setState(currentMotionState, facingLeft);
}

function defaultRestState() {
  return lastStatus?.active && !lastStatus.paused && lastStatus.kind === 'focus' ? 'focused' : 'idle';
}

function playTimedAction(state, message, durationMs = 3400, bubbleMs = durationMs) {
  clearTimeout(actionAnimTimeout);
  setMotionState(state);
  if (message) say(message, bubbleMs);
  actionAnimTimeout = setTimeout(() => setMotionState(defaultRestState()), durationMs);
}

function applyRankFlair(gymRank) {
  for (const cls of RANK_CLASSES) pet.classList.remove(cls);
  currentRankFlair = gymRank?.flair && RANK_CLASSES.includes(gymRank.flair) ? gymRank.flair : '';
  if (currentRankFlair) {
    pet.classList.add(currentRankFlair);
  }
  chimtu3D?.setRankFlair(currentRankFlair);
}

function say(message, duration = 6500) {
  if (!message) return;
  clearTimeout(bubbleTimeout);
  bubble.textContent = message;
  bubble.classList.add('show');
  bubbleTimeout = setTimeout(() => bubble.classList.remove('show'), duration);
}

function playChime(kind) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = kind === 'break' ? [523.25, 659.25] : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.11;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // Ignore audio errors when desktop audio is unavailable
  }
}

function playThudSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.16);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore audio errors when desktop audio is unavailable
  }
}

function motivation() {
  if (pet.classList.contains('sleeping') || currentSettings.dnd || !currentSettings.pepTalksEnabled) return;
  say(lines[Math.floor(Math.random() * lines.length)]);
}

function formatCountdown(remainingSeconds) {
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = String(remainingSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function formatLiveTaskLabel(dueMs) {
  const diff = dueMs - Date.now();
  if (diff <= 0) {
    const overMins = Math.max(1, Math.floor(Math.abs(diff) / 60000));
    return overMins < 60 ? `Overdue ${overMins}m` : `Overdue ${Math.floor(overMins / 60)}h ${overMins % 60}m`;
  }
  const secs = Math.ceil(diff / 1000);
  if (secs < 120) {
    return `${formatCountdown(secs)} left`;
  }
  const totalMins = Math.ceil(diff / 60000);
  if (totalMins < 60) return `${totalMins}m left`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
}

function renderTaskPill() {
  if (!watchedTask || !watchedTask.timing?.hasDue || lastStatus?.active) {
    taskPill.classList.remove('show', 'urgent', 'overdue');
    clearInterval(taskPillTimer);
    taskPillTimer = undefined;
    return;
  }
  const dueMs = watchedTask.timing.dueMs;
  const remainingMs = Number.isFinite(dueMs) ? dueMs - Date.now() : watchedTask.timing.remainingMs;
  const overdue = remainingMs <= 0;
  const urgent = !overdue && remainingMs <= 30 * 60 * 1000;
  taskPillTitle.textContent = watchedTask.title;
  taskPillTime.textContent = Number.isFinite(dueMs) ? formatLiveTaskLabel(dueMs) : watchedTask.timing.label;
  taskPill.classList.toggle('overdue', overdue);
  taskPill.classList.toggle('urgent', urgent);
  taskPill.classList.add('show');

  if (!taskPillTimer && Number.isFinite(dueMs)) {
    taskPillTimer = setInterval(renderTaskPill, 1000);
  }
}

function renderBadge(status) {
  lastStatus = status;
  if (!status?.active) {
    focusBadge.classList.remove('show', 'break', 'paused');
    focusTask.textContent = '';
    focusTask.classList.remove('show');
    focusProgressBar.style.width = '0%';
    clearInterval(badgeTimer);
    badgeTimer = undefined;
    renderTaskPill();
    return;
  }

  const label = status.paused
    ? 'PAUSED'
    : status.kind === 'break'
      ? 'BREAK'
      : 'FOCUS';
  focusBadgeText.textContent = `${label} ${formatCountdown(status.remainingSeconds)}`;
  const taskLabel = String(status.task || '').trim();
  focusTask.textContent = taskLabel;
  focusTask.classList.toggle('show', Boolean(taskLabel));
  focusProgressBar.style.width = `${Math.round((status.progress || 0) * 100)}%`;
  focusBadge.classList.toggle('break', status.kind === 'break' && !status.paused);
  focusBadge.classList.toggle('paused', status.paused);
  focusBadge.classList.add('show');
  renderTaskPill();
}

async function refreshFocusBadge() {
  const status = await window.chimtu.focusStatus();
  renderBadge(status);
}

function startBadgePolling() {
  clearInterval(badgeTimer);
  void refreshFocusBadge();
  badgeTimer = setInterval(() => {
    void refreshFocusBadge();
  }, 1000);
}

function showCountdownBubble(status) {
  if (status?.active) {
    const prefix = status.paused ? 'Paused' : status.kind === 'break' ? 'Break' : 'Focus';
    say(`${prefix}: ${formatCountdown(status.remainingSeconds)}`, 1600);
    return;
  }
  if (watchedTask && watchedTask.timing?.hasDue) {
    say(`${watchedTask.title}: ${watchedTask.timing.label}`, 2200);
  }
}

function closePitch() {
  pitch.classList.remove('show');
  window.chimtu.setPitchOpen(false);
}

pet.addEventListener('mouseenter', () => {
  clearInterval(hoverTimer);
  if (badgeTimer) {
    showCountdownBubble(lastStatus);
    hoverTimer = setInterval(() => showCountdownBubble(lastStatus), 1000);
    return;
  }
  void window.chimtu.focusStatus().then(showCountdownBubble);
});

pet.addEventListener('mouseleave', () => {
  clearInterval(hoverTimer);
  hoverTimer = undefined;
  chimtu3D?.setPointerLook(0);
});

pet.addEventListener('mousemove', (event) => {
  const width = petCanvas.clientWidth || 80;
  const normX = (event.clientX / width) * 2 - 1;
  chimtu3D?.setPointerLook(normX);
});

function handlePokeReaction() {
  if (pitch.classList.contains('show')) return;
  if (pet.classList.contains('sleeping')) {
    say('Zzz... 5 more reps.', 2200);
    return;
  }
  if (lastStatus?.active && !lastStatus.paused && lastStatus.kind === 'focus') {
    say(lastStatus.task ? `Locked in: ${lastStatus.task}` : 'Locked in! Keep pushing.', 2400);
    return;
  }
  const anim = Math.random() < 0.5 ? 'flexing' : 'shadowbox';
  const quip = POKE_LINES[Math.floor(Math.random() * POKE_LINES.length)];
  playTimedAction(anim, quip, 2200, 2600);
}

pet.addEventListener('dblclick', async (event) => {
  if (event.target.closest('form, button, textarea, input, .task-pill')) return;
  clearTimeout(clickReactionTimer);
  clickReactionTimer = undefined;
  const status = await window.chimtu.focusStatus();
  if (!status.active) {
    await window.chimtu.startTimer(25, 'focus');
  } else if (status.paused) {
    await window.chimtu.resumeTimer();
  } else {
    await window.chimtu.pauseTimer();
  }
});

let dragging = false;
let pendingDrag = null;
let dragFrame;

taskSnoozeBtn.addEventListener('click', async () => {
  if (!watchedTask?.id) return;
  const targetAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  await window.chimtu.setTaskDeadline(watchedTask.id, targetAt);
  say('Snoozed 5m!', 2400);
});

taskDoneBtn.addEventListener('click', async () => {
  if (!watchedTask?.id) return;
  const title = watchedTask.title;
  await window.chimtu.completeTask(watchedTask.id);
  playTimedAction('cheering', `Done: ${title}!`, 2600, 3200);
});

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('form, button, textarea, input, .task-pill')) return;
  pendingDrag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  pet.setPointerCapture(event.pointerId);
});

pet.addEventListener('pointermove', (event) => {
  if (pendingDrag && !dragging) {
    if (Math.hypot(event.clientX - pendingDrag.x, event.clientY - pendingDrag.y) < 4) return;
    dragging = true;
    clearTimeout(clickReactionTimer);
    clickReactionTimer = undefined;
    clearMotionClasses();
    pet.classList.add('picked-up');
    chimtu3D?.setState('picked-up');
    window.chimtu.beginPetDrag({ x: pendingDrag.x, y: pendingDrag.y });
  }
  if (!dragging || dragFrame) return;
  dragFrame = requestAnimationFrame(() => {
    window.chimtu.movePet();
    dragFrame = undefined;
  });
});

function endDrag(event) {
  if (pet.hasPointerCapture(event.pointerId)) pet.releasePointerCapture(event.pointerId);
  if (!dragging) {
    if (pendingDrag && event.type === 'pointerup') {
      pendingDrag = null;
      clearTimeout(clickReactionTimer);
      clickReactionTimer = setTimeout(() => {
        clickReactionTimer = undefined;
        handlePokeReaction();
      }, 220);
      return;
    }
    pendingDrag = null;
    return;
  }
  pendingDrag = null;
  dragging = false;
  if (dragFrame) cancelAnimationFrame(dragFrame);
  dragFrame = undefined;
  pet.classList.remove('picked-up');
  window.chimtu.endPetDrag();
}

pet.addEventListener('pointerup', endDrag);
pet.addEventListener('pointercancel', endDrag);

document.getElementById('cancel-pitch').addEventListener('click', closePitch);

pitch.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = pitch.querySelector('button[type="submit"]');
  submit.disabled = true;
  let result;
  try {
    result = await window.chimtu.pitchIdea(idea.value);
  } catch {
    result = { ok: false, message: 'Could not save that note. Please try again.' };
  } finally {
    submit.disabled = false;
  }
  if (!result.ok) return say(result.message);
  idea.value = '';
  closePitch();
  say(result.message, 5500);
});

idea.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (!event.shiftKey || event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    pitch.requestSubmit();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && pitch.classList.contains('show')) {
    closePitch();
  }
});

setTimeout(motivation, 2500);
setInterval(motivation, 20 * 60 * 1000);

window.chimtu.onPetAction(({ event, state, facingLeft, kind, minutes, task, message, settings, gymRank, soundEnabled, heavy, sleeping, watchedTask: nextWatchedTask, overdue, high }) => {
  if (event === 'settings-updated' && settings) {
    currentSettings = settings;
    dndPill.classList.toggle('show', Boolean(settings.dnd));
  }
  if (event === 'high-jump-launch') {
    clearTimeout(actionAnimTimeout);
    setMotionState('jumping', facingLeft);
    if (high) {
      clearTimeout(throbLaunchTimer);
      pet.classList.add('throb-launch');
      chimtu3D?.triggerLaunchThrob();
      throbLaunchTimer = setTimeout(() => pet.classList.remove('throb-launch'), 480);
    }
  }
  if (event === 'task-watch-updated') {
    watchedTask = nextWatchedTask || null;
    renderTaskPill();
  }
  if (event === 'task-reminder') {
    if (nextWatchedTask) {
      watchedTask = nextWatchedTask;
      renderTaskPill();
    }
    say(message, 8000);
    if (overdue && currentSettings.soundEnabled) playChime('break');
  }
  if (event === 'rank-updated' && gymRank) {
    applyRankFlair(gymRank);
  }
  if (event === 'motion-state') {
    clearTimeout(actionAnimTimeout);
    setMotionState(state, facingLeft);
  }
  if (event === 'ground-thud') {
    clearTimeout(actionAnimTimeout);
    setMotionState('thud');
    if (currentSettings.soundEnabled) playThudSound();
    if (!currentSettings.dnd) {
      const thudMsg = sleeping
        ? '*THUD* ...still napping.'
        : heavy
          ? THUD_LINES[Math.floor(Math.random() * THUD_LINES.length)]
          : 'Oof! Solid landing.';
      say(thudMsg, 2600);
    }
    actionAnimTimeout = setTimeout(() => {
      setMotionState(sleeping ? 'sleeping' : defaultRestState());
    }, 2000);
  }
  if (event === 'summon') {
    if (lastStatus?.active && !lastStatus.paused && lastStatus.kind === 'focus') {
      say(lastStatus.task ? `Locked in: ${lastStatus.task}!` : 'Locked in right here!', 2600);
    } else {
      playTimedAction('flexing', 'Right here! Ready to lift!', 2400);
    }
  }
  if (event === 'flex') playTimedAction('flexing', 'Light weight, baby!', 3200);
  if (event === 'workout') playTimedAction('working-out', 'Pumping a quick set!', 4200);
  if (event === 'pushups') playTimedAction('pushups', 'Drop and give me 10!', 4200);
  if (event === 'shadowbox') playTimedAction('shadowbox', 'Jab, cross — crisp!', 3600);
  if (event === 'hydrate-anim') playTimedAction('hydrating', 'Hydrate & reset!', 4000);
  if (event === 'sleep') {
    clearTimeout(actionAnimTimeout);
    setMotionState('sleeping');
    say('Zzz... recovery builds muscle.', 7000);
  }
  if (event === 'wake') playTimedAction('flexing', 'I\'m up! Let\'s crush a set.', 2600, 5500);
  if (event === 'open-pitch') {
    pitch.classList.add('show');
    window.chimtu.setPitchOpen(true);
    requestAnimationFrame(() => idea.focus());
  }
  if (event === 'timer-start') {
    clearTimeout(actionAnimTimeout);
    setMotionState(kind === 'focus' ? 'focused' : 'idle');
    startBadgePolling();
    const taskPrefix = task ? ` (${task})` : '';
    const label = kind === 'break'
      ? `${minutes}m break — recharge!`
      : `${minutes}m focus${taskPrefix}. Lock in!`;
    say(label, 5500);
  }
  if (event === 'timer-paused') {
    clearTimeout(actionAnimTimeout);
    setMotionState('idle');
    void refreshFocusBadge();
    say('Timer paused.', 3500);
  }
  if (event === 'timer-resumed') {
    setMotionState(kind === 'focus' ? 'focused' : 'idle');
    startBadgePolling();
    say('Back on the clock!', 3500);
  }
  if (event === 'timer-cancelled') {
    clearTimeout(actionAnimTimeout);
    setMotionState('idle');
    void refreshFocusBadge();
    say('Timer cancelled.', 3500);
  }
  if (event === 'timer-complete') {
    clearTimeout(actionAnimTimeout);
    setMotionState('cheering');
    void refreshFocusBadge();
    if (soundEnabled) playChime(kind);
    const doneMsg = kind === 'break'
      ? 'Break done! Next set ready.'
      : `${minutes}m focus complete! LET'S GO!`;
    say(doneMsg, 9000);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 9000);
  }
  if (event === 'stretch') playTimedAction('stretching', 'Shoulders back — 30s stretch break.', 5000, 7500);
  if (event === 'hydrate') playTimedAction('hydrating', 'Hydration check! Grab a sip of water.', 4800, 7500);
  if (event === 'cloud-status') say(message, 5500);
  if (event === 'agent-reply') {
    const animMap = {
      flex: 'flexing',
      workout: 'working-out',
      stretch: 'stretching',
      'hydrate-anim': 'hydrating',
      sleep: 'sleeping',
      wake: 'flexing'
    };
    const resolved = animMap[state] || state;
    if (resolved === 'sleeping') {
      clearTimeout(actionAnimTimeout);
      setMotionState('sleeping');
      if (message) say(message, 4500);
    } else if (resolved && resolved !== 'idle' && resolved !== 'focused' && MOTION_CLASSES.includes(resolved)) {
      playTimedAction(resolved, message, 3600, 4800);
    } else {
      if (resolved === 'focused') setMotionState('focused');
      if (message) say(message, 4500);
    }
  }
});
