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
  onMenuState(callback) {
    return subscribe('menu-state', callback);
  },
  getSettings() {
    return ipcRenderer.invoke('get-settings');
  },
  getMenuState() {
    return ipcRenderer.invoke('get-menu-state');
  },
  openPetMenu() {
    return ipcRenderer.invoke('open-pet-menu');
  },
  closeCuteMenu() {
    ipcRenderer.send('close-cute-menu');
  },
  runMenuCommand(command, payload) {
    return ipcRenderer.invoke('menu-command', { command, payload });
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
