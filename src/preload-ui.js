const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kidBrowser', {
  navigate: (input) => ipcRenderer.send('ui:navigate', String(input || '')),
  goBack: () => ipcRenderer.send('ui:go-back'),
  goForward: () => ipcRenderer.send('ui:go-forward'),
  reload: () => ipcRenderer.send('ui:reload'),
  goHome: () => ipcRenderer.send('ui:go-home'),
  newTab: (url) => ipcRenderer.send('ui:new-tab', url ? String(url) : ''),
  selectTab: (tabId) => ipcRenderer.send('ui:select-tab', tabId),
  closeTab: (tabId) => ipcRenderer.send('ui:close-tab', tabId),
  onNavState: (callback) => {
    ipcRenderer.on('nav-state', (_event, state) => callback(state));
  },
  onTabsState: (callback) => {
    ipcRenderer.on('tabs-state', (_event, state) => callback(state));
  },
  getI18n: () => ipcRenderer.invoke('ui:get-i18n'),
});
