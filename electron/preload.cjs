// Узкий мост: рендерер получает только то, что перечислено здесь (см. src/lib/platform.ts)
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('shoal', {
  platform: process.platform,
  selectFolders: () => ipcRenderer.invoke('shoal:select-folders'),
  openWorkspace: (id, folders) => ipcRenderer.invoke('shoal:open-workspace', id, folders),
  closeWorkspace: (id) => ipcRenderer.invoke('shoal:close-workspace', id),
  runTool: (id, name, input) => ipcRenderer.invoke('shoal:run-tool', id, name, input),
})
