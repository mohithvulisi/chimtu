const { app, BrowserWindow, Menu, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');

let petWindow;
let focusTimer;
let focusStartedAt;
let stretchTimer;
let hydrationTimer;
let dragOffset;
let focusApps = '';
let focusBreachActive = false;
let positionSaveTimer;
const focusDurationMs = 25 * 60 * 1000;
let quitting = false;

function sendToPet(event, payload) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet-action', { event, ...payload });
  }
}

function positionFile() {
  return path.join(app.getPath('userData'), 'chimtu-position.json');
}

function savedPosition() {
  try {
    const { x, y } = JSON.parse(fs.readFileSync(positionFile(), 'utf8'));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    const visible = screen.getAllDisplays().some(({ workArea }) => (
      x >= workArea.x - 132 && x <= workArea.x + workArea.width - 48
      && y >= workArea.y - 187 && y <= workArea.y + workArea.height - 48
    ));
    return visible ? { x, y } : undefined;
  } catch {
    return undefined;
  }
}

function savePositionSoon() {
  clearTimeout(positionSaveTimer);
  positionSaveTimer = setTimeout(() => {
    if (!petWindow || petWindow.isDestroyed()) return;
    try {
      fs.mkdirSync(path.dirname(positionFile()), { recursive: true });
      const [x, y] = petWindow.getPosition();
      fs.writeFileSync(positionFile(), JSON.stringify({ x, y }));
    } catch (error) {
      console.error('Unable to save Chimtu position:', error.message);
    }
  }, 250);
}

function startFocusTimer(apps = '') {
  clearTimeout(focusTimer);
  focusStartedAt = Date.now();
  focusApps = apps;
  focusBreachActive = false;
  sendToPet('focus-start', { minutes: 25, apps });
  focusTimer = setTimeout(() => {
    focusTimer = undefined;
    focusStartedAt = undefined;
    focusApps = '';
    focusBreachActive = false;
    sendToPet('focus-complete', {});
    relayToUiPath('focus-complete', { minutes: 25 });
  }, focusDurationMs);
}

function returnPetToCorner() {
  movePetToCorner();
  sendToPet('focus-breach', { apps: focusApps });
}

function movePetToCorner() {
  if (!petWindow || petWindow.isDestroyed()) return;
  const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [width, height] = petWindow.getSize();
  petWindow.setPosition(
    workArea.x + workArea.width - width - 16,
    workArea.y + workArea.height - height - 16
  );
  sendToPet('pull-up', {});
}

function focusStatus() {
  if (!focusStartedAt) return { active: false, remainingSeconds: 0 };
  return {
    active: true,
    remainingSeconds: Math.max(0, Math.ceil((focusDurationMs - (Date.now() - focusStartedAt)) / 1000))
  };
}

function startWellnessCues() {
  stretchTimer = setInterval(() => sendToPet('stretch', {}), 45 * 60 * 1000);
  hydrationTimer = setInterval(() => sendToPet('hydrate', {}), 60 * 60 * 1000);
}

async function relayToUiPath(event, payload) {
  const endpoint = process.env.UIPATH_FLOW_WEBHOOK_URL;
  const apiKey = process.env.UIPATH_FLOW_API_KEY;
  if (!endpoint || !apiKey) {
    sendToPet('cloud-status', { message: 'Cloud sync is ready when the UiPath webhook URL and API key are configured.' });
    return;
  }

  const controller = new AbortController();
  const requestTimeout = setTimeout(() => controller.abort(), 8000);
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new Error('The UiPath Flow webhook must use HTTPS.');
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chimtu-key': apiKey },
      body: JSON.stringify({ event, occurredAt: new Date().toISOString(), payload }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Flow returned ${response.status}`);
    sendToPet('cloud-status', { message: 'Synced with your UiPath cloud brain.' });
  } catch (error) {
    console.error('UiPath Flow sync failed:', error.message);
    sendToPet('cloud-status', { message: 'Cloud sync could not be completed. Your pet is still working locally.' });
  } finally {
    clearTimeout(requestTimeout);
  }
}

function petMenu() {
  return Menu.buildFromTemplate([
    { label: 'Wake Chimtu', click: () => sendToPet('wake', {}) },
    { label: 'Make him sleep', click: () => sendToPet('sleep', {}) },
    { label: 'Pitch an idea', click: () => sendToPet('open-pitch', {}) },
    { label: 'Set a 25 min focus timer', click: () => sendToPet('configure-focus', {}) },
    { label: 'Move to focus corner', click: movePetToCorner },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
}

ipcMain.handle('focus-status', () => focusStatus());
ipcMain.handle('open-pet-menu', () => petMenu().popup({ window: petWindow }));
ipcMain.handle('start-focus-timer', (_event, apps) => {
  startFocusTimer(String(apps || '').trim().slice(0, 250));
  return focusStatus();
});
ipcMain.handle('resume-focus', () => {
  focusBreachActive = false;
  if (petWindow && !petWindow.isDestroyed()) petWindow.focus();
});
ipcMain.handle('pitch-idea', async (_event, idea) => {
  const text = String(idea || '').trim().slice(0, 500);
  if (!text) return { ok: false, message: 'Tell Chimtu a little more about your idea.' };
  void relayToUiPath('idea-pitched', { idea: text });
  return { ok: true };
});
ipcMain.on('begin-pet-drag', (_event, offset) => {
  const x = Number(offset?.x);
  const y = Number(offset?.y);
  dragOffset = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
});
ipcMain.on('move-pet', () => {
  if (!dragOffset || !petWindow || petWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  petWindow.setPosition(Math.round(cursor.x - dragOffset.x), Math.round(cursor.y - dragOffset.y));
});
ipcMain.on('end-pet-drag', () => {
  dragOffset = undefined;
});

function createWindow() {
  const position = savedPosition();
  petWindow = new BrowserWindow({
    width: 180,
    height: 235,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    ...(position || {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  petWindow.setMenuBarVisibility(false);
  petWindow.loadFile('index.html');
  petWindow.webContents.on('context-menu', (event) => {
    event.preventDefault();
    petMenu().popup({ window: petWindow });
  });
  petWindow.on('blur', () => {
    if (focusStartedAt && !focusBreachActive) {
      focusBreachActive = true;
      returnPetToCorner();
    }
  });
  petWindow.on('moved', savePositionSoon);
}

app.whenReady().then(() => {
  createWindow();
  startWellnessCues();
});
app.on('window-all-closed', (event) => {
  if (!quitting) event.preventDefault();
});
app.on('before-quit', () => {
  quitting = true;
  clearTimeout(focusTimer);
  clearInterval(stretchTimer);
  clearInterval(hydrationTimer);
  clearTimeout(positionSaveTimer);
  if (petWindow && !petWindow.isDestroyed()) {
    try {
      fs.mkdirSync(path.dirname(positionFile()), { recursive: true });
      const [x, y] = petWindow.getPosition();
      fs.writeFileSync(positionFile(), JSON.stringify({ x, y }));
    } catch (error) {
      console.error('Unable to save Chimtu position:', error.message);
    }
  }
});
