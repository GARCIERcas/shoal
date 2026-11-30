import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Message, Prefs, Profile, Provider, Session, Step, Theme } from './types'
import { DEMO_PROVIDER, demoSession, migrateSteps, runProvider } from './lib/providers'
import { uid, useMediaQuery, usePersistent } from './lib/util'
import { Sidebar } from './components/Sidebar'
import { Chat } from './components/Chat'
import { Settings, type SettingsTab } from './components/Settings'
import { Sea } from './components/Sea'

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 440

const newSession = (providerId: string, folders: string[] = []): Session => ({
  id: uid(),
  title: 'Новая сессия',
  folders,
  providerId,
  messages: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

const titleFrom = (text: string) => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > 48 ? t.slice(0, 46).trimEnd() + '…' : t
}

/** Сессии из прошлых версий: другой формат шагов и не завершённые стримы. */
const migrate = (list: Session[]): Session[] =>
  list.map((s) => ({
    ...s,
    messages: s.messages.map((m) =>
      m.role === 'assistant'
        ? {
            ...m,
            steps: migrateSteps(m.steps),
            phase: m.phase ?? 'done',
            streaming: false,
          }
        : m,
    ),
  }))

export function App() {
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  const narrow = useMediaQuery('(max-width: 860px)')

  const [theme, setTheme] = usePersistent<Theme>('shoal.theme', prefersDark ? 'dark' : 'light')
  const [providers, setProviders] = usePersistent<Provider[]>('shoal.providers', [DEMO_PROVIDER])
  const [sessions, setSessions] = usePersistent<Session[]>('shoal.sessions', () => [demoSession()])
  const [activeId, setActiveId] = usePersistent<string | null>('shoal.active', 'demo-welcome')
  const [sidebarW, setSidebarW] = usePersistent<number>('shoal.sidebarW', 264)
  const [profile, setProfile] = usePersistent<Profile>('shoal.profile', { name: '' })
  const [prefs, setPrefs] = usePersistent<Prefs>('shoal.prefs', { sea: true })
  const [sidebarOpen, setSidebarOpen] = useState(!narrow)
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null)
  const [runningId, setRunningId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Один раз приводим сохранённые сессии к текущему формату
  useEffect(() => setSessions(migrate), [setSessions])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => setSidebarOpen(!narrow), [narrow])

  const allProviders = useMemo(
    () => (providers.some((p) => p.id === 'demo') ? providers : [DEMO_PROVIDER, ...providers]),
    [providers],
  )

  const active = sessions.find((s) => s.id === activeId) ?? null

  const patchSession = useCallback(
    (id: string, fn: (s: Session) => Session) => setSessions((list) => list.map((s) => (s.id === id ? fn(s) : s))),
    [setSessions],
  )

  const patchMessage = useCallback(
    (sid: string, mid: string, fn: (m: Message) => Message) =>
      patchSession(sid, (s) => ({ ...s, messages: s.messages.map((m) => (m.id === mid ? fn(m) : m)) })),
    [patchSession],
  )

  const createSession = useCallback(() => {
    const s = newSession(active?.providerId ?? allProviders[allProviders.length - 1].id, active?.folders ?? [])
    setSessions((list) => [s, ...list])
    setActiveId(s.id)
    if (narrow) setSidebarOpen(false)
    return s
  }, [active, allProviders, narrow, setSessions, setActiveId])

  const ensureSession = () => active ?? createSession()

  const deleteSession = (id: string) => {
    if (runningId === id) abortRef.current?.abort()
    setSessions((list) => list.filter((s) => s.id !== id))
    if (activeId === id) setActiveId(null)
  }

  /** cutAt: id сообщения, с которого история отбрасывается (повтор и правка). */
  const send = async (text: string, opts?: { providerId?: string; folders?: string[]; cutAt?: string }) => {
    if (runningId) return
    const base = ensureSession()
    const providerId = opts?.providerId ?? base.providerId
    const folders = opts?.folders ?? base.folders
    const provider = allProviders.find((p) => p.id === providerId) ?? DEMO_PROVIDER

    const cut = opts?.cutAt ? base.messages.findIndex((m) => m.id === opts.cutAt) : -1
    const prior = cut >= 0 ? base.messages.slice(0, cut) : base.messages
    const user: Message = { id: uid(), role: 'user', content: text }
    const reply: Message = { id: uid(), role: 'assistant', content: '', steps: [], phase: 'reply', streaming: true }
    const history = [...prior, user]

    patchSession(base.id, (s) => ({
      ...s,
      providerId,
      folders,
      title: prior.length ? s.title : titleFrom(text),
      messages: [...prior, user, reply],
      updatedAt: Date.now(),
    }))

    const ctrl = new AbortController()
    abortRef.current = ctrl
    setRunningId(base.id)
    const started = performance.now()

    const patch = (fn: (m: Message) => Message) => patchMessage(base.id, reply.id, fn)
    const patchStep = (i: number, fn: (s: Step) => Step) =>
      patch((m) => ({ ...m, steps: (m.steps ?? []).map((s, j) => (j === i ? fn(s) : s)) }))

    try {
      await runProvider(
        { provider, history, folders, signal: ctrl.signal },
        {
          onText: (chunk) => patch((m) => ({ ...m, content: m.content + chunk })),
          onPlan: (steps) => patch((m) => ({ ...m, phase: 'plan', steps })),
          onStepStart: (i) => {
            patch((m) => ({ ...m, phase: 'run' }))
            patchStep(i, (s) => ({ ...s, status: 'running', startedAt: Date.now() }))
          },
          onStepText: (i, chunk) => patchStep(i, (s) => ({ ...s, output: s.output + chunk })),
          onStepEnd: (i, status) => patchStep(i, (s) => ({ ...s, status, endedAt: Date.now() })),
        },
      )
      const secs = ((performance.now() - started) / 1000).toFixed(1)
      patch((m) => ({ ...m, streaming: false, phase: 'done', summary: `done in ${secs}s` }))
    } catch (e) {
      const aborted = ctrl.signal.aborted
      patch((m) => ({
        ...m,
        streaming: false,
        phase: 'done',
        steps: m.steps?.map((s) => (s.status === 'pending' || s.status === 'running' ? { ...s, status: 'skipped' } : s)),
        error: aborted ? undefined : e instanceof Error ? e.message : String(e),
        summary: aborted ? 'остановлено' : undefined,
      }))
    } finally {
      abortRef.current = null
      setRunningId(null)
      patchSession(base.id, (s) => ({ ...s, updatedAt: Date.now() }))
    }
  }

  const stop = () => abortRef.current?.abort()

  const retry = () => {
    const lastUser = active && [...active.messages].reverse().find((m) => m.role === 'user')
    if (lastUser) send(lastUser.content, { cutAt: lastUser.id })
  }

  return (
    <div className="app" style={{ '--sidebar-w': `${sidebarW}px` } as React.CSSProperties}>
      <Sidebar
        open={sidebarOpen}
        overlay={narrow}
        width={sidebarW}
        minWidth={SIDEBAR_MIN}
        maxWidth={SIDEBAR_MAX}
        onResize={setSidebarW}
        sessions={sessions}
        activeId={activeId}
        runningId={runningId}
        theme={theme}
        profile={profile}
        onSelect={(id) => {
          setActiveId(id)
          if (narrow) setSidebarOpen(false)
        }}
        onNew={createSession}
        onDelete={deleteSession}
        onClose={() => setSidebarOpen(false)}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenSettings={(tab) => setSettingsTab(tab)}
      />
      <Chat
        session={active}
        providers={allProviders}
        running={runningId !== null && runningId === active?.id}
        busy={runningId !== null}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onNew={createSession}
        onSend={send}
        onStop={stop}
        onRetry={retry}
        onEdit={(id, text) => send(text, { cutAt: id })}
        onRename={(title) => active && patchSession(active.id, (s) => ({ ...s, title }))}
        onChangeFolders={(folders) => active && patchSession(active.id, (s) => ({ ...s, folders }))}
        onChangeProvider={(providerId) => active && patchSession(active.id, (s) => ({ ...s, providerId }))}
        onOpenSettings={() => setSettingsTab('models')}
      />
      {prefs.sea && <Sea />}
      {settingsTab && (
        <Settings
          tab={settingsTab}
          onTab={setSettingsTab}
          providers={providers.filter((p) => p.id !== 'demo')}
          theme={theme}
          prefs={prefs}
          profile={profile}
          onTheme={setTheme}
          onPrefs={setPrefs}
          onProfile={setProfile}
          onChange={(list) => setProviders([DEMO_PROVIDER, ...list])}
          onClose={() => setSettingsTab(null)}
        />
      )}
    </div>
  )
}
