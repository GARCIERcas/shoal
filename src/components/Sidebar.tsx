import { useEffect, useMemo, useRef, useState } from 'react'
import type { Profile, Session, Theme } from '../types'
import { relativeDay } from '../lib/util'
import { Logo, Spinner } from './UI'
import { IconMoon, IconPlus, IconSearch, IconSettings, IconSidebar, IconSun, IconTrash, IconUser } from './Icons'
import type { SettingsTab } from './Settings'

interface Props {
  open: boolean
  overlay: boolean
  width: number
  minWidth: number
  maxWidth: number
  onResize: (w: number) => void
  sessions: Session[]
  activeId: string | null
  runningId: string | null
  theme: Theme
  profile: Profile
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
  onToggleTheme: () => void
  onOpenSettings: (tab: SettingsTab) => void
}

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')

export function Sidebar(p: Props) {
  const [query, setQuery] = useState('')
  const [dragging, setDragging] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [menu])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = [...p.sessions]
      .filter((s) => !q || s.title.toLowerCase().includes(q) || s.messages.some((m) =>
        m.content.toLowerCase().includes(q) ||
        m.parts?.some((part) => part.kind === 'text' && part.text.toLowerCase().includes(q)),
      ))
      .sort((a, b) => b.updatedAt - a.updatedAt)
    const map = new Map<string, Session[]>()
    for (const s of list) {
      const k = relativeDay(s.updatedAt)
      map.set(k, [...(map.get(k) ?? []), s])
    }
    return [...map.entries()]
  }, [p.sessions, query])

  const clamp = (w: number) => Math.round(Math.min(Math.max(w, p.minWidth), p.maxWidth))

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startW = p.width
    setDragging(true)
    document.body.classList.add('resizing')
    const move = (ev: PointerEvent) => p.onResize(clamp(startW + ev.clientX - startX))
    const up = () => {
      setDragging(false)
      document.body.classList.remove('resizing')
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const name = p.profile.name.trim()

  return (
    <>
      {p.overlay && p.open && <div className="scrim" onClick={p.onClose} />}
      <aside
        className={`sidebar ${p.open ? 'open' : ''} ${p.overlay ? 'overlay' : ''} ${dragging ? 'dragging' : ''}`}
        aria-hidden={!p.open}
      >
        <div className="sidebar-head">
          <Logo />
          <button className="icon-btn" onClick={p.onClose} title="Скрыть панель (Ctrl B)" aria-label="Скрыть панель">
            <IconSidebar />
          </button>
        </div>

        <div className="sidebar-actions">
          <button className="new-session" onClick={p.onNew}>
            <IconPlus />
            <span>Новая сессия</span>
            <kbd className="mono">Ctrl N</kbd>
          </button>

          <label className="search">
            <IconSearch />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск" aria-label="Поиск по сессиям" />
          </label>
        </div>

        <nav className="sessions">
          {groups.length === 0 && <p className="sessions-empty mute">{query ? 'Ничего не нашлось' : 'Сессий пока нет'}</p>}
          {groups.map(([label, items]) => (
            <section key={label}>
              <h3 className="group-label">{label}</h3>
              {items.map((s) => (
                <div
                  key={s.id}
                  className={`session ${s.id === p.activeId ? 'active' : ''}`}
                  onClick={() => p.onSelect(s.id)}
                  onKeyDown={(e) => e.key === 'Enter' && p.onSelect(s.id)}
                  role="button"
                  tabIndex={0}
                >
                  <span className="session-title">{s.title}</span>
                  {s.id === p.runningId ? (
                    <Spinner className="session-spinner" />
                  ) : (
                    <button
                      className="icon-btn session-del"
                      title="Удалить"
                      aria-label="Удалить сессию"
                      onClick={(e) => {
                        e.stopPropagation()
                        p.onDelete(s.id)
                      }}
                    >
                      <IconTrash width={14} height={14} />
                    </button>
                  )}
                </div>
              ))}
            </section>
          ))}
        </nav>

        <div className="sidebar-foot" ref={menuRef}>
          {menu && (
            <div className="menu menu-up" role="menu">
              <button role="menuitem" className="menu-item" onClick={() => (setMenu(false), p.onOpenSettings('profile'))}>
                <span className="menu-label">
                  <IconUser width={15} height={15} /> Профиль
                </span>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => (setMenu(false), p.onOpenSettings('models'))}>
                <span className="menu-label">
                  <IconSettings width={15} height={15} /> Модели и ключи
                </span>
              </button>
              <button role="menuitem" className="menu-item" onClick={() => (setMenu(false), p.onOpenSettings('general'))}>
                <span className="menu-label">
                  <IconSettings width={15} height={15} /> Настройки
                </span>
              </button>
            </div>
          )}
          <button
            className="profile-btn"
            onClick={() => setMenu((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menu}
            title="Профиль и настройки"
          >
            <span className="avatar" aria-hidden>
              {name ? initials(name) : <IconUser width={15} height={15} />}
            </span>
            <span className="profile-name">{name || 'Профиль'}</span>
          </button>
          <button className="icon-btn" onClick={() => p.onOpenSettings('general')} title="Настройки" aria-label="Настройки">
            <IconSettings />
          </button>
          <button
            className="icon-btn"
            onClick={p.onToggleTheme}
            title={p.theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            aria-label="Сменить тему"
          >
            {p.theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        </div>

        {!p.overlay && (
          <div
            className="resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Ширина панели"
            aria-valuemin={p.minWidth}
            aria-valuemax={p.maxWidth}
            aria-valuenow={p.width}
            tabIndex={0}
            onPointerDown={startDrag}
            onDoubleClick={() => p.onResize(264)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') p.onResize(clamp(p.width - 16))
              if (e.key === 'ArrowRight') p.onResize(clamp(p.width + 16))
            }}
          />
        )}
      </aside>
    </>
  )
}
