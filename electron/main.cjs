// Оболочка Electron. Dev: npm run electron:dev, сборка: npm run electron:build
const { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { executeTool } = require('./workspace.cjs')

const indexFile = path.join(__dirname, '..', 'dist', 'index.html')
const devURL = process.env.SHOAL_DEV_URL
const workspaces = new Map()
let approvedFolders = new Set()

function isAppURL(url) {
  try {
    const current = new URL(url)
    return devURL ? current.origin === new URL(devURL).origin : current.href === pathToFileURL(indexFile).href
  } catch {
    return false
  }
}

function appWindow(event) {
  const win = BrowserWindow.fromWebContents(event.sender)
  const frame = event.senderFrame
  if (!win || !frame || frame !== event.sender.mainFrame || !isAppURL(frame.url)) {
    throw new Error('Доступ к рабочей папке разрешён только приложению shoal.')
  }
  return win
}

const grantsFile = () => path.join(app.getPath('userData'), 'workspace-folders.json')

function closeWorkspace(id, senderId) {
  const workspace = workspaces.get(id)
  if (workspace?.senderId !== senderId) return
  workspace.controller.abort()
  workspaces.delete(id)
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 420,
    minHeight: 520,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f1f1f' : '#fafafa',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })

  win.once('ready-to-show', () => win.show())

  // Внешние ссылки открываем в браузере, новые окна внутри приложения не создаём
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  const senderId = win.webContents.id
  const cancelWorkspaces = () => {
    for (const id of workspaces.keys()) closeWorkspace(id, senderId)
  }
  win.webContents.on('will-navigate', (event) => {
    if (!isAppURL(event.url)) event.preventDefault()
  })
  win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) cancelWorkspaces()
  })
  win.webContents.on('render-process-gone', cancelWorkspaces)
  win.webContents.once('destroyed', cancelWorkspaces)

  if (devURL) win.loadURL(devURL)
  else win.loadFile(indexFile)
}

ipcMain.handle('shoal:select-folders', async (event) => {
  const win = appWindow(event)
  const res = await dialog.showOpenDialog(win, {
    title: 'Рабочие папки',
    properties: ['openDirectory', 'multiSelections', 'createDirectory'],
  })
  if (res.canceled) return []
  const folders = await Promise.all(res.filePaths.map((folder) => fs.realpath(folder)))
  for (const folder of folders) approvedFolders.add(folder)
  await fs.writeFile(grantsFile(), JSON.stringify([...approvedFolders]))
  return folders
})

ipcMain.handle('shoal:open-workspace', (event, id, folders) => {
  appWindow(event)
  if (typeof id !== 'string' || !id || workspaces.has(id) || !Array.isArray(folders)) {
    throw new Error('Некорректный запрос рабочей папки.')
  }
  const roots = [...new Set(folders.filter((folder) => approvedFolders.has(folder)))]
  if (roots.length) workspaces.set(id, { roots, senderId: event.sender.id, controller: new AbortController(), busy: false })
  return roots
})

ipcMain.handle('shoal:close-workspace', (event, id) => {
  appWindow(event)
  closeWorkspace(id, event.sender.id)
})

ipcMain.handle('shoal:run-tool', async (event, id, name, input) => {
  const win = appWindow(event)
  const workspace = workspaces.get(id)
  if (!workspace || workspace.senderId !== event.sender.id || workspace.busy) {
    return { ok: false, output: 'Рабочая папка недоступна или уже выполняется инструмент.' }
  }
  workspace.busy = true
  try {
    return await executeTool(workspace, name, input, async (command, cwd, signal) => {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'Запуск команды',
        message: 'Разрешить запуск команды?',
        detail: cwd + '\n\n' + command + '\n\nКоманда будет запущена с правами текущего пользователя.',
        buttons: ['Отклонить', 'Запустить'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        signal,
      })
      return response === 1
    })
  } catch (error) {
    return { ok: false, output: error.message }
  } finally {
    workspace.busy = false
  }
})

app.whenReady().then(async () => {
  try {
    const saved = JSON.parse(await fs.readFile(grantsFile(), 'utf8'))
    if (Array.isArray(saved)) approvedFolders = new Set(saved.filter((folder) => typeof folder === 'string' && path.isAbsolute(folder)))
  } catch {
    // No folders have been granted yet, or the grants file is unreadable.
  }
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
