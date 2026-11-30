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
  onFocusAgentInput(callback) {
    return subscribe('focus-agent-input', callback);
  },
  askAgent(message) {
    return ipcRenderer.invoke('agent-ask', message);
  },
  clearAgentHistory() {
    return ipcRenderer.invoke('agent-clear');
  },
  openAgentConsole() {
    return ipcRenderer.invoke('open-agent-console');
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
  startTimer(minutes, kind = 'focus', task = '') {
    return ipcRenderer.invoke('start-timer', { minutes, kind, task });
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
  addTask(payload) {
    return ipcRenderer.invoke('tasks-add', payload);
  },
  completeTask(taskId) {
    return ipcRenderer.invoke('tasks-complete', taskId);
  },
  pinTask(taskId) {
    return ipcRenderer.invoke('tasks-pin', taskId);
  },
  setTaskDeadline(taskId, targetAt) {
    return ipcRenderer.invoke('tasks-set-deadline', { taskId, targetAt });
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
