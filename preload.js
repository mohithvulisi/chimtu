const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chimtu', {
  onPetAction(callback) {
    ipcRenderer.on('pet-action', (_event, action) => callback(action));
  },
  focusStatus() {
    return ipcRenderer.invoke('focus-status');
  },
  openPetMenu() {
    return ipcRenderer.invoke('open-pet-menu');
  },
  startFocusTimer(apps) {
    return ipcRenderer.invoke('start-focus-timer', apps);
  },
  resumeFocus() {
    return ipcRenderer.invoke('resume-focus');
  },
  pitchIdea(idea) {
    return ipcRenderer.invoke('pitch-idea', idea);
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
