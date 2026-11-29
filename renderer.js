const pet = document.getElementById('pet');
const bubble = document.getElementById('bubble');
const pitch = document.getElementById('pitch');
const idea = document.getElementById('idea');
const dndPill = document.getElementById('dnd-pill');
const focusBadge = document.getElementById('focus-badge');
const focusBadgeText = document.getElementById('focus-badge-text');
const focusProgressBar = document.getElementById('focus-progress-bar');

const lines = [
  'One more rep. You have got this!',
  'Small steps build strong habits.',
  'Focus now, celebrate later.',
  'Your future self is cheering.',
  'Breathe in. Lock in. Lift on.',
  'Discipline is your superpower.'
];

const MOTION_CLASSES = [
  'walking',
  'climbing',
  'sitting',
  'flexing',
  'working-out',
  'hydrating',
  'stretching',
  'sleeping',
  'cheering'
];

let bubbleTimeout;
let actionAnimTimeout;
let hoverTimer;
let badgeTimer;
let lastStatus = { active: false, paused: false, kind: 'focus', remainingSeconds: 0, progress: 0 };
let currentSettings = { pepTalksEnabled: true, dnd: false, soundEnabled: true, roamingEnabled: true };

function clearMotionClasses(keep = []) {
  for (const cls of MOTION_CLASSES) {
    if (!keep.includes(cls)) pet.classList.remove(cls);
  }
}

function setMotionState(state, facingLeft) {
  clearMotionClasses();
  if (typeof facingLeft === 'boolean') {
    pet.classList.toggle('facing-left', facingLeft);
  }
  if (state && MOTION_CLASSES.includes(state)) {
    pet.classList.add(state);
  }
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

function motivation() {
  if (pet.classList.contains('sleeping') || currentSettings.dnd || !currentSettings.pepTalksEnabled) return;
  say(lines[Math.floor(Math.random() * lines.length)]);
}

function formatCountdown(remainingSeconds) {
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = String(remainingSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function renderBadge(status) {
  lastStatus = status;
  if (!status?.active) {
    focusBadge.classList.remove('show', 'break', 'paused');
    focusProgressBar.style.width = '0%';
    clearInterval(badgeTimer);
    badgeTimer = undefined;
    return;
  }

  const label = status.paused
    ? 'PAUSED'
    : status.kind === 'break'
      ? 'BREAK'
      : 'FOCUS';
  focusBadgeText.textContent = `${label} ${formatCountdown(status.remainingSeconds)}`;
  focusProgressBar.style.width = `${Math.round((status.progress || 0) * 100)}%`;
  focusBadge.classList.toggle('break', status.kind === 'break' && !status.paused);
  focusBadge.classList.toggle('paused', status.paused);
  focusBadge.classList.add('show');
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
  if (!status?.active) return;
  const prefix = status.paused ? 'Paused' : status.kind === 'break' ? 'Break' : 'Focus';
  say(`${prefix}: ${formatCountdown(status.remainingSeconds)}`, 1600);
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
});

pet.addEventListener('dblclick', async (event) => {
  if (event.target.closest('form, button, textarea')) return;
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
let dragFrame;

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('form, button, textarea, input')) return;
  dragging = true;
  clearMotionClasses();
  pet.classList.add('picked-up');
  pet.setPointerCapture(event.pointerId);
  window.chimtu.beginPetDrag({ x: event.clientX, y: event.clientY });
});

pet.addEventListener('pointermove', () => {
  if (!dragging || dragFrame) return;
  dragFrame = requestAnimationFrame(() => {
    window.chimtu.movePet();
    dragFrame = undefined;
  });
});

function endDrag(event) {
  if (!dragging) return;
  dragging = false;
  if (dragFrame) cancelAnimationFrame(dragFrame);
  dragFrame = undefined;
  if (pet.hasPointerCapture(event.pointerId)) pet.releasePointerCapture(event.pointerId);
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

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && pitch.classList.contains('show')) {
    closePitch();
  }
});

setTimeout(motivation, 2500);
setInterval(motivation, 20 * 60 * 1000);

window.chimtu.onPetAction(({ event, state, facingLeft, kind, minutes, message, settings, soundEnabled }) => {
  if (event === 'settings-updated' && settings) {
    currentSettings = settings;
    dndPill.classList.toggle('show', Boolean(settings.dnd));
  }
  if (event === 'motion-state') {
    clearTimeout(actionAnimTimeout);
    setMotionState(state, facingLeft);
  }
  if (event === 'flex') {
    clearTimeout(actionAnimTimeout);
    setMotionState('flexing');
    say('Light weight, baby!', 3200);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 3200);
  }
  if (event === 'workout') {
    clearTimeout(actionAnimTimeout);
    setMotionState('working-out');
    say('Pumping a quick set!', 4200);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 4200);
  }
  if (event === 'hydrate-anim') {
    clearTimeout(actionAnimTimeout);
    setMotionState('hydrating');
    say('Hydrate & reset!', 4000);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 4000);
  }
  if (event === 'sleep') {
    clearTimeout(actionAnimTimeout);
    setMotionState('sleeping');
    say('Zzz... recovery builds muscle.', 7000);
  }
  if (event === 'wake') {
    clearTimeout(actionAnimTimeout);
    setMotionState('flexing');
    say('I\'m up! Let\'s crush a set.', 5500);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 2600);
  }
  if (event === 'open-pitch') {
    pitch.classList.add('show');
    window.chimtu.setPitchOpen(true);
    requestAnimationFrame(() => idea.focus());
  }
  if (event === 'timer-start') {
    clearTimeout(actionAnimTimeout);
    setMotionState('idle');
    startBadgePolling();
    const label = kind === 'break' ? `${minutes}m break — recharge!` : `${minutes}m focus. Lock in!`;
    say(label, 5500);
  }
  if (event === 'timer-paused') {
    void refreshFocusBadge();
    say('Timer paused.', 3500);
  }
  if (event === 'timer-resumed') {
    startBadgePolling();
    say('Back on the clock!', 3500);
  }
  if (event === 'timer-cancelled') {
    clearTimeout(actionAnimTimeout);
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
  if (event === 'stretch') {
    clearTimeout(actionAnimTimeout);
    setMotionState('stretching');
    say('Shoulders back — 30s stretch break.', 7500);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 5000);
  }
  if (event === 'hydrate') {
    clearTimeout(actionAnimTimeout);
    setMotionState('hydrating');
    say('Hydration check! Grab a sip of water.', 7500);
    actionAnimTimeout = setTimeout(() => setMotionState('idle'), 4800);
  }
  if (event === 'cloud-status') say(message, 5500);
});
