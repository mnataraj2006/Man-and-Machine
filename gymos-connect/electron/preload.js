const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gymosConnect', {
  getState: () => ipcRenderer.invoke('get-state'),
  pairGym: (payload) => ipcRenderer.invoke('pair-gym', payload),
  detectNetwork: (port) => ipcRenderer.invoke('detect-network', port),
  saveSettings: (payload) => ipcRenderer.invoke('save-settings', payload),
  listDevices: () => ipcRenderer.invoke('list-devices'),
  registerDevice: (payload) => ipcRenderer.invoke('register-device', payload),
  getSyncStatus: () => ipcRenderer.invoke('get-sync-status'),
  getLogs: () => ipcRenderer.invoke('get-logs'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  runDiagnostics: () => ipcRenderer.invoke('run-diagnostics'),
  exportDiagnostics: () => ipcRenderer.invoke('export-diagnostics'),
  restartService: () => ipcRenderer.invoke('restart-service'),
  disconnectBridge: () => ipcRenderer.invoke('disconnect-bridge'),
  completeReplacement: (revokeOldBridge) => ipcRenderer.invoke('complete-replacement', revokeOldBridge),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  discoverDeviceUsers: (deviceId) => ipcRenderer.invoke('discover-device-users', deviceId),
  getDiscoveredUsers: (deviceId) => ipcRenderer.invoke('get-discovered-users', deviceId),
  listMigrationSessions: () => ipcRenderer.invoke('list-migration-sessions'),
  submitDiscoveredUsers: (payload) => ipcRenderer.invoke('submit-discovered-users', payload),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onNavigateTab: (cb) => {
    const handler = (_event, tab) => cb(tab);
    ipcRenderer.on('navigate-tab', handler);
    return () => ipcRenderer.removeListener('navigate-tab', handler);
  },
});
