/**
 * Мост к нативной оболочке. В Electron preload кладёт API в window.shoal,
 * в браузере используются веб-фолбэки.
 */
export interface ToolResult {
  output: string
  ok: boolean
}

export interface ShoalBridge {
  platform: string
  selectFolders: () => Promise<string[]>
  openWorkspace: (id: string, folders: string[]) => Promise<string[]>
  closeWorkspace: (id: string) => Promise<void>
  runTool: (id: string, name: string, input: Record<string, unknown>) => Promise<ToolResult>
}

declare global {
  interface Window {
    shoal?: ShoalBridge
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<{ name: string }>
  }
}

export async function pickFolders(): Promise<string[]> {
  if (window.shoal) return window.shoal.selectFolders()
  if (window.showDirectoryPicker) {
    try {
      const handle = await window.showDirectoryPicker({ mode: 'read' })
      // Браузер не отдаёт полный путь, только имя папки
      return [`~/${handle.name}`]
    } catch {
      return []
    }
  }
  const path = window.prompt('Путь к папке проекта', '~/project')
  return path ? [path.trim()] : []
}
