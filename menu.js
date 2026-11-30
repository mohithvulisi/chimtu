const moodTag = document.getElementById('mood-tag');
const closeBtn = document.getElementById('close-btn');
const climbBtn = document.getElementById('climb-btn');
const toggleRoam = document.getElementById('toggle-roam');
const toggleSound = document.getElementById('toggle-sound');
const togglePep = document.getElementById('toggle-pep');
const sleepBtn = document.getElementById('sleep-btn');
const hideBtn = document.getElementById('hide-btn');
const quitBtn = document.getElementById('quit-btn');

let currentState = { settings: {}, sleeping: false };

function render(state) {
  if (!state) return;
  currentState = state;
  const s = state.settings || {};
  const sleeping = Boolean(state.sleeping);

  moodTag.textContent = sleeping ? 'Zzz' : s.roamingEnabled ? 'Roaming' : 'Chillin';
  toggleRoam.classList.toggle('on', Boolean(s.roamingEnabled));
  toggleSound.classList.toggle('on', Boolean(s.soundEnabled));
  togglePep.classList.toggle('on', Boolean(s.pepTalksEnabled));
  sleepBtn.textContent = sleeping ? '☀️ Wake' : '😴 Sleep';
}

async function runCommand(cmd, payload) {
  const next = await window.chimtu.runMenuCommand(cmd, payload);
  if (next) render(next);
}

for (const btn of document.querySelectorAll('[data-action]')) {
  btn.addEventListener('click', () => {
    void runCommand('action', btn.getAttribute('data-action'));
  });
}

climbBtn.addEventListener('click', () => {
  void runCommand('climb');
});

toggleRoam.addEventListener('click', () => {
  void runCommand('toggle-setting', 'roamingEnabled');
});

toggleSound.addEventListener('click', () => {
  void runCommand('toggle-setting', 'soundEnabled');
});

togglePep.addEventListener('click', () => {
  void runCommand('toggle-setting', 'pepTalksEnabled');
});

sleepBtn.addEventListener('click', () => {
  void runCommand('toggle-sleep');
});

hideBtn.addEventListener('click', () => {
  void runCommand('hide');
});

quitBtn.addEventListener('click', () => {
  void runCommand('quit');
});

closeBtn.addEventListener('click', () => {
  window.chimtu.closeCuteMenu();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    window.chimtu.closeCuteMenu();
  }
});

window.chimtu.onMenuState(render);
void window.chimtu.getMenuState().then(render);
