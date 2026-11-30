import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Message, MessagePart, Prefs, Profile, Provider, Session, Theme } from './types'
import { DEMO_PROVIDER, demoSession, runProvider } from './lib/providers'
import { uid, useMediaQuery, usePersistent } from './lib/util'
import { Sidebar } from './components/Sidebar'
import { Chat } from './components/Chat'
import { Settings, type SettingsTab } from './components/Settings'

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

type LegacyMessage = Message & {
  phase?: string
  steps?: { id?: string; title?: string; detail?: string; label?: string; output?: string; status?: string }[]
}

function restoreMessage(message: LegacyMessage): Message {
  if (message.role === 'user') return message
  const { steps, phase: _phase, ...m } = message
  const parts: MessagePart[] = m.parts ?? [
    ...(m.content ? [{ kind: 'text' as const, text: m.content }] : []),
    ...(Array.isArray(steps) ? steps : []).flatMap((step): MessagePart[] => {
      if (!step || step.status === 'pending' || (step.status === 'skipped' && !step.output)) return []
      return [{
        kind: 'tool', id: step.id ?? uid(), title: 'Архив · ' + (step.title ?? step.detail ?? step.label ?? ''),
        output: step.output ?? '', status: step.status === 'error' ? 'error' : step.status === 'running' || step.status === 'skipped' ? 'stopped' : 'done',
      }]
    }),
  ]
  return {
    ...m, content: '', streaming: false, summary: m.streaming ? 'прервано' : m.summary,
    demo: m.demo ?? (m.id === 'd2'),
    parts: parts.map((part) => part.kind === 'tool' && part.status === 'running' ? { ...part, status: 'stopped' } : part),
  }
}

const migrate = (list: Session[]): Session[] => list.map((s) => ({
  ...s,
  messages: s.messages.map(restoreMessage),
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
    if (abortRef.current) return
    const base = ensureSession()
    const providerId = opts?.providerId ?? base.providerId
    const folders = opts?.folders ?? base.folders
    const provider = allProviders.find((p) => p.id === providerId) ?? DEMO_PROVIDER

    const cut = opts?.cutAt ? base.messages.findIndex((m) => m.id === opts.cutAt) : -1
    const prior = cut >= 0 ? base.messages.slice(0, cut) : base.messages
    const user: Message = { id: uid(), role: 'user', content: text }
    const reply: Message = { id: uid(), role: 'assistant', content: '', parts: [], streaming: true, demo: provider.kind === 'demo' }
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
    try {
      await runProvider(
        { id: reply.id, provider, history, folders, signal: ctrl.signal },
        {
          onText: (chunk) => patch((m) => {
            const parts = m.parts ?? []
            const last = parts.at(-1)
            return { ...m, parts: last?.kind === 'text'
              ? [...parts.slice(0, -1), { kind: 'text', text: last.text + chunk }]
              : [...parts, { kind: 'text', text: chunk }] }
          }),
          onToolStart: (tool) => patch((m) => ({ ...m, parts: [...(m.parts ?? []), tool] })),
          onToolEnd: (id, result) => patch((m) => ({
            ...m,
            parts: m.parts?.map((part) => part.kind === 'tool' && part.id === id
              ? { ...part, output: result.output, status: result.ok ? 'done' : 'error' }
              : part),
          })),
        },
      )
      ctrl.signal.throwIfAborted()
      const secs = ((performance.now() - started) / 1000).toFixed(1)
      patch((m) => ({ ...m, streaming: false, summary: `done in ${secs}s` }))
    } catch (e) {
      const aborted = ctrl.signal.aborted
      patch((m) => ({
        ...m,
        streaming: false,
        parts: m.parts?.map((part) => part.kind === 'tool' && part.status === 'running' ? { ...part, status: 'stopped' } : part),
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
        showSea={prefs.sea}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onNew={createSession}
        onSend={send}
        onStop={stop}
        onRetry={retry}
        onEdit={(id, text) => send(text, { cutAt: id })}
        onRename={(title) => active && patchSession(active.id, (s) => ({ ...s, title }))}
        onChangeFolders={(folders) => patchSession(ensureSession().id, (s) => ({ ...s, folders }))}
        onChangeProvider={(providerId) => patchSession(ensureSession().id, (s) => ({ ...s, providerId }))}
        onOpenSettings={() => setSettingsTab('models')}
      />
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
