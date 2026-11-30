const pet = document.getElementById('pet');
const petCanvas = document.getElementById('pet-canvas');
const bubble = document.getElementById('bubble');

const PEP_LINES = [
  'One more rep. You have got this!',
  'Small steps build strong habits.',
  'Breathe in. Lock in. Lift on.',
  'Keep stacking those reps!'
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
  'flexing',
  'working-out',
  'pushups',
  'shadowbox',
  'hydrating',
  'stretching',
  'sleeping',
  'cheering'
];

let bubbleTimeout;
let actionAnimTimeout;
let clickReactionTimer;
let throbLaunchTimer;
let chimtu3D = null;
let currentMotionState = 'idle';
let currentFacingLeft;
let currentSettings = { pepTalksEnabled: true, soundEnabled: true, roamingEnabled: true };

void import('./lib/chimtu-3d.mjs')
  .then(({ createChimtu3D }) => {
    chimtu3D = createChimtu3D(petCanvas);
    chimtu3D.setState(currentMotionState, currentFacingLeft);
  })
  .catch((err) => {
    console.error('Failed to initialize 3D Chimtu:', err);
  });

function clearMotionClasses() {
  for (const cls of MOTION_CLASSES) {
    pet.classList.remove(cls);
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

function playTimedAction(state, message, durationMs = 3400, bubbleMs = durationMs) {
  clearTimeout(actionAnimTimeout);
  setMotionState(state);
  if (message) say(message, bubbleMs);
  actionAnimTimeout = setTimeout(() => setMotionState('idle'), durationMs);
}

function say(message, duration = 5000) {
  if (!message) return;
  clearTimeout(bubbleTimeout);
  bubble.textContent = message;
  bubble.classList.add('show');
  bubbleTimeout = setTimeout(() => bubble.classList.remove('show'), duration);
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
  if (pet.classList.contains('sleeping') || !currentSettings.pepTalksEnabled) return;
  say(PEP_LINES[Math.floor(Math.random() * PEP_LINES.length)]);
}

pet.addEventListener('mouseleave', () => {
  chimtu3D?.setPointerLook(0);
});

pet.addEventListener('mousemove', (event) => {
  const width = petCanvas.clientWidth || 80;
  const normX = (event.clientX / width) * 2 - 1;
  chimtu3D?.setPointerLook(normX);
});

function handlePokeReaction() {
  if (pet.classList.contains('sleeping')) {
    say('Zzz... 5 more reps.', 2200);
    return;
  }
  const anim = Math.random() < 0.5 ? 'flexing' : 'shadowbox';
  const quip = POKE_LINES[Math.floor(Math.random() * POKE_LINES.length)];
  playTimedAction(anim, quip, 2200, 2600);
}

pet.addEventListener('dblclick', () => {
  clearTimeout(clickReactionTimer);
  clickReactionTimer = undefined;
  if (pet.classList.contains('sleeping')) return;
  playTimedAction('cheering', "LET'S GO!", 2600, 2800);
});

let dragging = false;
let pendingDrag = null;
let dragFrame;

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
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

setTimeout(motivation, 2500);
setInterval(motivation, 20 * 60 * 1000);

window.chimtu.onPetAction(({ event, state, facingLeft, settings, heavy, sleeping, high }) => {
  if (event === 'settings-updated' && settings) {
    currentSettings = settings;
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
  if (event === 'motion-state') {
    clearTimeout(actionAnimTimeout);
    setMotionState(state, facingLeft);
  }
  if (event === 'ground-thud') {
    clearTimeout(actionAnimTimeout);
    setMotionState('thud');
    if (currentSettings.soundEnabled) playThudSound();
    const thudMsg = sleeping
      ? '*THUD* ...still napping.'
      : heavy
        ? THUD_LINES[Math.floor(Math.random() * THUD_LINES.length)]
        : 'Oof! Solid landing.';
    say(thudMsg, 2600);
    actionAnimTimeout = setTimeout(() => {
      setMotionState(sleeping ? 'sleeping' : 'idle');
    }, 2000);
  }
  if (event === 'summon') playTimedAction('flexing', 'Right here! Ready to lift!', 2400);
  if (event === 'flex') playTimedAction('flexing', 'Light weight, baby!', 3200);
  if (event === 'workout') playTimedAction('working-out', 'Pumping a quick set!', 4200);
  if (event === 'pushups') playTimedAction('pushups', 'Drop and give me 10!', 4200);
  if (event === 'shadowbox') playTimedAction('shadowbox', 'Jab, cross — crisp!', 3600);
  if (event === 'hydrate-anim') playTimedAction('hydrating', 'Hydrate & reset!', 4000);
  if (event === 'stretch') playTimedAction('stretching', 'Shoulders back — quick stretch.', 4500);
  if (event === 'sleep') {
    clearTimeout(actionAnimTimeout);
    setMotionState('sleeping');
    say('Zzz... recovery builds muscle.', 6000);
  }
  if (event === 'wake') playTimedAction('flexing', 'I\'m up! Let\'s crush a set.', 2600, 4500);
});
