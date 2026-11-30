import { useEffect, useRef, useState } from 'react'
import type { Message, Provider, Session, ToolActivity } from '../types'
import { Markdown } from './Markdown'
import { CopyButton, FishMark, Spinner } from './UI'
import { Composer } from './Composer'
import { Sea } from './Sea'
import { IconChevronRight, IconEdit, IconPlay, IconPlus, IconRetry, IconSidebar } from './Icons'

interface Props {
  session: Session | null
  providers: Provider[]
  running: boolean
  busy: boolean
  sidebarOpen: boolean
  showSea: boolean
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

  useEffect(() => {
    stick.current = true
  }, [p.session?.id])

  // Автопрокрутка, пока пользователь сам не прокрутил вверх
  useEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTo({ top: el.scrollHeight })
  }, [last, p.session?.id])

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
      {p.showSea && <Sea />}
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
                <AssistantMessage key={m.id} m={m} workspace={folders.length === 1 ? folders[0] : undefined}
                  canRetry={!p.busy && m.id === last?.id} onRetry={p.onRetry} />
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

const fullText = (m: Message) =>
  m.parts?.map((part) => part.kind === 'text'
    ? part.text
    : [[part.title, part.detail].filter(Boolean).join(' · '), part.output].filter(Boolean).join('\n'),
  ).join('\n\n') ?? m.content

function AssistantMessage({ m, workspace, canRetry, onRetry }: { m: Message; workspace?: string; canRetry: boolean; onRetry: () => void }) {
  const parts = m.parts ?? []
  const last = parts.at(-1)
  const waiting = m.streaming && (!last || (last.kind === 'tool' && last.status !== 'running'))
  const ok = m.summary?.startsWith('done')
  const blocks: (Extract<NonNullable<Message['parts']>[number], { kind: 'text' }> | ToolActivity[])[] = []
  for (const part of parts) {
    const block = blocks.at(-1)
    if (part.kind === 'text') blocks.push(part)
    else if (Array.isArray(block)) block.push(part)
    else blocks.push([part])
  }

  return (
    <div className="msg msg-assistant">
      <div className="who">
        <FishMark />
        {m.demo ? 'shoal · демо' : 'shoal'}
      </div>
      {blocks.map((block, index) => Array.isArray(block)
        ? <ToolLog key={block[0].id} tools={block} workspace={workspace} />
        : <Markdown key={index} text={block.text} />)}
      {m.streaming && last?.kind === 'text' && <span className="caret" aria-hidden />}
      {waiting && (
        <div className="thinking">
          <Spinner /> думаю
        </div>
      )}

      {m.error && <p className="error">Не получилось: {m.error}</p>}

      {!m.streaming && (
        <div className="msg-foot">
          {m.summary && (
            <span className={ok ? 'summary mono summary-ok' : 'summary mono'}>
              {ok && <span className="summary-fish" aria-hidden="true">·∘oO&gt;</span>}
              {ok ? 'готово · ' + m.summary.replace('done in ', '') : m.summary}
            </span>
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

const TOOL_STATUS: Record<ToolActivity['status'], string> = {
  running: 'в работе', done: 'готово', error: 'ошибка', stopped: 'остановлено',
}

const TOOL_MARK = new Map([
  ['Просмотр папки', 'o'],
  ['Чтение файла', 'o'],
  ['Изменение файла', 'O'],
  ['Создание файла', 'O'],
  ['Команда', '○'],
])

function ToolLog({ tools, workspace }: { tools: ToolActivity[]; workspace?: string }) {
  return (
    <section className="tool-log mono" aria-label="Журнал действий">
      <header className="tool-log-head">
        <span className="tool-log-dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="tool-log-label" title={workspace}>{workspace ?? 'журнал действий'}</span>
      </header>
      {tools.map((tool) => <ToolView key={tool.id} tool={tool} />)}
    </section>
  )
}

function ToolView({ tool }: { tool: ToolActivity }) {
  const [open, setOpen] = useState<boolean | undefined>()
  const canOpen = !!tool.output.trim()
  const expanded = canOpen && (open ?? tool.status === 'error')
  const row = (
    <>
      <span className="tool-mark" aria-hidden="true">{TOOL_MARK.get(tool.title) ?? '·'}</span>
      <span className="tool-title">{tool.title}</span>
      <span className="tool-detail">{tool.detail}</span>
      <span className="tool-status">{TOOL_STATUS[tool.status]}</span>
      {tool.status === 'running' && <span className="tool-cursor" aria-hidden="true" />}
      {canOpen && <IconChevronRight className="tool-chevron" width={14} height={14} aria-hidden />}
    </>
  )
  return (
    <div className={'tool tool-' + tool.status}>
      {canOpen ? (
        <button className="tool-row" onClick={() => setOpen(!expanded)} aria-expanded={expanded}>
          {row}
        </button>
      ) : (
        <div className="tool-row" role={tool.status === 'running' ? 'status' : undefined}>{row}</div>
      )}
      {expanded && <pre className="tool-output" tabIndex={0} aria-label="Вывод инструмента">{tool.output}</pre>}
    </div>
  )
}
