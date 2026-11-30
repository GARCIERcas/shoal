import { useEffect, useRef, useState } from 'react'
import type { Message, Provider, Session, Step } from '../types'
import { Markdown } from './Markdown'
import { CopyButton, Spinner, StageTag } from './UI'
import { Composer } from './Composer'
import { IconChevronRight, IconEdit, IconPlay, IconPlus, IconRetry, IconSidebar } from './Icons'

interface Props {
  session: Session | null
  providers: Provider[]
  running: boolean
  busy: boolean
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onNew: () => void
  onSend: (text: string, opts?: { providerId?: string; folders?: string[] }) => void
  onStop: () => void
  onRetry: () => void
  onEdit: (messageId: string, text: string) => void
  onRename: (title: string) => void
  onChangeFolders: (folders: string[]) => void
  onChangeProvider: (id: string) => void
  onOpenSettings: () => void
}

const SUGGESTIONS = ['Найди, почему падает сборка', 'Покрой модуль auth тестами', 'Объясни структуру проекта']

export function Chat(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const messages = p.session?.messages ?? []
  const last = messages[messages.length - 1]
  const lastUserId = [...messages].reverse().find((m) => m.role === 'user')?.id

  // Автопрокрутка, пока пользователь сам не прокрутил вверх
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight })
  }, [last?.content, last?.steps, messages.length])

  useEffect(() => {
    stick.current = true
  }, [p.session?.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        p.onNew()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        p.onToggleSidebar()
      }
      if (e.key === 'Escape' && p.running) p.onStop()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [p])

  const providerId = p.session?.providerId ?? p.providers[p.providers.length - 1]?.id ?? 'demo'
  const folders = p.session?.folders ?? []
  const empty = messages.length === 0

  return (
    <main className="chat">
      <header className="chat-head">
        {!p.sidebarOpen && (
          <div className="chat-head-actions">
            <button className="icon-btn" onClick={p.onToggleSidebar} title="Показать панель (Ctrl B)" aria-label="Показать панель">
              <IconSidebar />
            </button>
            <button className="icon-btn" onClick={p.onNew} title="Новая сессия (Ctrl N)" aria-label="Новая сессия">
              <IconPlus />
            </button>
          </div>
        )}
        {p.session && !empty ? <Title key={p.session.id} value={p.session.title} onChange={p.onRename} /> : <span className="chat-title" />}
      </header>

      <div
        className="chat-scroll"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {empty ? (
          <div className="empty">
            <h2 className="hello">
              <span className="grad">С чего начнём?</span>
              <span className="hello-sub">Выберите папку и опишите задачу.</span>
            </h2>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="chip" onClick={() => p.onSend(s)} disabled={p.busy}>
                  {s}
                </button>
              ))}
              <button
                className="chip"
                disabled={p.busy}
                onClick={() =>
                  p.onSend('Пользователей выкидывает из аккаунта через час. Найди причину и почини.', {
                    providerId: 'demo',
                    folders: folders.length ? folders : ['~/projects/shoal-web'],
                  })
                }
              >
                <IconPlay width={12} height={12} /> Показать демо
              </button>
            </div>
          </div>
        ) : (
          <div className="thread">
            {messages.map((m) =>
              m.role === 'user' ? (
                <UserMessage
                  key={m.id}
                  m={m}
                  canEdit={!p.busy && m.id === lastUserId}
                  onEdit={(text) => p.onEdit(m.id, text)}
                />
              ) : (
                <AssistantMessage key={m.id} m={m} canRetry={!p.busy && m.id === last?.id} onRetry={p.onRetry} />
              ),
            )}
          </div>
        )}
      </div>

      <Composer
        key={p.session?.id ?? 'none'}
        providers={p.providers}
        providerId={providerId}
        folders={folders}
        running={p.running}
        busy={p.busy}
        onSend={(t) => p.onSend(t)}
        onStop={p.onStop}
        onChangeFolders={p.onChangeFolders}
        onChangeProvider={p.onChangeProvider}
        onOpenSettings={p.onOpenSettings}
      />
    </main>
  )
}

/** Заголовок сессии: двойной клик переименовывает. */
function Title({ value, onChange }: { value: string; onChange: (t: string) => void }) {
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState(value)
  if (!edit) {
    return (
      <h1 className="chat-title" title="Двойной клик, чтобы переименовать" onDoubleClick={() => (setDraft(value), setEdit(true))}>
        {value}
      </h1>
    )
  }
  const commit = () => {
    const t = draft.trim()
    if (t && t !== value) onChange(t)
    setEdit(false)
  }
  return (
    <input
      className="chat-title-input"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEdit(false)
      }}
      aria-label="Название сессии"
    />
  )
}

function UserMessage({ m, canEdit, onEdit }: { m: Message; canEdit: boolean; onEdit: (t: string) => void }) {
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState(m.content)

  if (edit) {
    const save = () => {
      const t = draft.trim()
      setEdit(false)
      if (t && t !== m.content) onEdit(t)
    }
    return (
      <div className="msg msg-user">
        <div className="user-edit">
          <textarea
            autoFocus
            value={draft}
            rows={Math.min(8, draft.split('\n').length + 1)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                save()
              }
              if (e.key === 'Escape') setEdit(false)
            }}
            aria-label="Изменить сообщение"
          />
          <div className="user-edit-bar">
            <button className="pill" onClick={() => setEdit(false)}>
              Отмена
            </button>
            <button className="pill pill-primary" onClick={save}>
              Отправить заново
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="msg msg-user">
      <div className="user-bubble">{m.content}</div>
      <div className="msg-actions">
        <CopyButton text={m.content} />
        {canEdit && (
          <button className="icon-btn" title="Изменить и отправить заново" aria-label="Изменить" onClick={() => (setDraft(m.content), setEdit(true))}>
            <IconEdit width={14} height={14} />
          </button>
        )}
      </div>
    </div>
  )
}

/** Текст ответа целиком: вступление и вывод шагов. Для копирования. */
const fullText = (m: Message) =>
  [m.content, ...(m.steps ?? []).filter((s) => s.output.trim()).map((s, i) => `${i + 1}. ${s.title}\n\n${s.output}`)].join('\n\n')

function AssistantMessage({ m, canRetry, onRetry }: { m: Message; canRetry: boolean; onRetry: () => void }) {
  const steps = m.steps ?? []
  const waitingText = m.streaming && m.phase === 'reply' && !m.content
  const planning = m.streaming && m.phase === 'reply' && !!m.content
  const doneCount = steps.filter((s) => s.status === 'done').length
  const ok = m.summary?.startsWith('done')

  return (
    <div className="msg msg-assistant">
      <div className="who">
        <span className="who-dot" aria-hidden />
        shoal
      </div>
      {waitingText && (
        <div className="thinking">
          <Spinner /> думаю
        </div>
      )}
      {m.content && <Markdown text={m.content} />}
      {m.streaming && m.phase === 'reply' && m.content && <span className="caret" aria-hidden />}

      {planning && <PlanningHint />}

      {steps.length > 0 && (
        <section className="plan" aria-label="План">
          <header className="plan-head">
            <span className="plan-title">План</span>
            <span className="plan-count mono">
              {doneCount}/{steps.length}
            </span>
            <span className="plan-bar" aria-hidden>
              <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
            </span>
          </header>
          <ol className="steps">
            {steps.map((s, i) => (
              <StepView key={s.id} s={s} n={i + 1} />
            ))}
          </ol>
        </section>
      )}

      {m.error && <p className="error">Не получилось: {m.error}</p>}

      {!m.streaming && (
        <div className="msg-foot">
          {m.summary && (
            <span className={`summary mono ${ok ? 'summary-ok' : ''}`}>{ok ? `готово · ${m.summary.replace('done in ', '')}` : m.summary}</span>
          )}
          <div className="msg-actions">
            <CopyButton text={fullText(m)} label="Скопировать ответ" />
            {canRetry && (
              <button className="icon-btn" title="Ответить заново" aria-label="Ответить заново" onClick={onRetry}>
                <IconRetry width={14} height={14} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function PlanningHint() {
  // Подсказка появляется, когда текст дописан, а плана ещё нет
  const [show, setShow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 900)
    return () => clearTimeout(t)
  }, [])
  if (!show) return null
  return (
    <div className="thinking planning">
      <Spinner /> планирую шаги
    </div>
  )
}

const dur = (s: Step) => (s.startedAt && s.endedAt ? `${((s.endedAt - s.startedAt) / 1000).toFixed(1)}s` : '')

function StepView({ s, n }: { s: Step; n: number }) {
  const [open, setOpen] = useState(s.status === 'running')
  const userToggled = useRef(false)

  // Текущий шаг раскрыт, завершённый сворачивается, если пользователь не трогал его сам
  useEffect(() => {
    if (userToggled.current) return
    setOpen(s.status === 'running')
  }, [s.status])

  const canOpen = s.output.trim().length > 0
  return (
    <li className={`step step-${s.status} ${open && canOpen ? 'open' : ''}`}>
      <button
        className="step-row"
        onClick={() => {
          if (!canOpen) return
          userToggled.current = true
          setOpen((v) => !v)
        }}
        aria-expanded={canOpen ? open : undefined}
        disabled={!canOpen}
      >
        <span className="step-mark" aria-hidden>
          {s.status === 'running' ? <Spinner /> : <span className={`step-n step-n-${s.status}`}>{s.status === 'error' ? '×' : n}</span>}
        </span>
        <span className="step-title">{s.title}</span>
        <StageTag stage={s.stage} />
        <span className="step-meta mono">{dur(s)}</span>
        <IconChevronRight className="step-chev" width={14} height={14} />
      </button>
      {open && canOpen && (
        <div className="step-body">
          <Markdown text={s.output} />
          {s.status === 'running' && <span className="caret" aria-hidden />}
        </div>
      )}
    </li>
  )
}
