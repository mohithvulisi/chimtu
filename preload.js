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
  pitchIdea(idea) {
    return ipcRenderer.invoke('pitch-idea', idea);
  }
});
