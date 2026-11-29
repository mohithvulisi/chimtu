const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('chimtu', {
  onPetAction(callback) {
    return subscribe('pet-action', callback);
  },
  onDashboardUpdated(callback) {
    return subscribe('dashboard-updated', callback);
  },
  focusStatus() {
    return ipcRenderer.invoke('focus-status');
  },
  getSettings() {
    return ipcRenderer.invoke('get-settings');
  },
  openPetMenu() {
    return ipcRenderer.invoke('open-pet-menu');
  },
  openDashboard() {
    return ipcRenderer.invoke('open-dashboard');
  },
  startTimer(minutes, kind = 'focus') {
    return ipcRenderer.invoke('start-timer', { minutes, kind });
  },
  pauseTimer() {
    return ipcRenderer.invoke('pause-timer');
  },
  resumeTimer() {
    return ipcRenderer.invoke('resume-timer');
  },
  cancelTimer() {
    return ipcRenderer.invoke('cancel-timer');
  },
  pitchIdea(idea) {
    return ipcRenderer.invoke('pitch-idea', idea);
  },
  getDashboardData() {
    return ipcRenderer.invoke('get-dashboard-data');
  },
  updateSettings(patch) {
    return ipcRenderer.invoke('update-settings', patch);
  },
  deleteIdea(ideaId) {
    return ipcRenderer.invoke('delete-idea', ideaId);
  },
  retrySyncIdeas() {
    return ipcRenderer.invoke('retry-sync-ideas');
  },
  setPitchOpen(open) {
    ipcRenderer.send('pitch-open', Boolean(open));
  },
  beginPetDrag(offset) {
    ipcRenderer.send('begin-pet-drag', offset);
  },
  movePet() {
    ipcRenderer.send('move-pet');
  },
  endPetDrag() {
    ipcRenderer.send('end-pet-drag');
  }
});
