// Узкий мост: рендерер получает только то, что перечислено здесь (см. src/lib/platform.ts)
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('shoal', {
  platform: process.platform,
  selectFolders: () => ipcRenderer.invoke('shoal:select-folders'),
})
