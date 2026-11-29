const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const path = require('path');

let petWindow;
let focusTimer;
let focusStartedAt;
let stretchTimer;
let hydrationTimer;
const focusDurationMs = 25 * 60 * 1000;
let quitting = false;

function sendToPet(event, payload) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet-action', { event, ...payload });
  }
}

function startFocusTimer() {
  clearTimeout(focusTimer);
  focusStartedAt = Date.now();
  sendToPet('focus-start', { minutes: 25 });
  focusTimer = setTimeout(() => {
    focusTimer = undefined;
    focusStartedAt = undefined;
    sendToPet('focus-complete', {});
    relayToUiPath('focus-complete', { minutes: 25 });
  }, focusDurationMs);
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

  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') throw new Error('The UiPath Flow webhook must use HTTPS.');
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chimtu-key': apiKey },
      body: JSON.stringify({ event, occurredAt: new Date().toISOString(), payload })
    });
    if (!response.ok) throw new Error(`Flow returned ${response.status}`);
    sendToPet('cloud-status', { message: 'Synced with your UiPath cloud brain.' });
  } catch (error) {
    console.error('UiPath Flow sync failed:', error.message);
    sendToPet('cloud-status', { message: 'Cloud sync could not be completed. Your pet is still working locally.' });
  }
}

function petMenu() {
  return Menu.buildFromTemplate([
    { label: 'Wake Chimtu', click: () => sendToPet('wake', {}) },
    { label: 'Make him sleep', click: () => sendToPet('sleep', {}) },
    { label: 'Pitch an idea', click: () => sendToPet('open-pitch', {}) },
    { label: 'Set a 25 min focus timer', click: startFocusTimer },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
}

ipcMain.handle('focus-status', () => focusStatus());
ipcMain.handle('open-pet-menu', () => petMenu().popup({ window: petWindow }));
ipcMain.handle('pitch-idea', async (_event, idea) => {
  const text = String(idea || '').trim().slice(0, 500);
  if (!text) return { ok: false, message: 'Tell Chimtu a little more about your idea.' };
  await relayToUiPath('idea-pitched', { idea: text });
  return { ok: true };
});

function createWindow() {
  petWindow = new BrowserWindow({
    width: 230,
    height: 290,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  petWindow.setMenuBarVisibility(false);
  petWindow.loadFile('index.html');
  petWindow.webContents.on('context-menu', () => petMenu().popup({ window: petWindow }));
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
});
