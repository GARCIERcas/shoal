import { useEffect, useState } from 'react'
import type { Prefs, Profile, Provider, Theme } from '../types'
import { PROVIDER_PRESETS } from '../lib/providers'
import { uid } from '../lib/util'
import { IconMoon, IconPlus, IconSun, IconTrash, IconUser, IconX } from './Icons'
import { initials } from './Sidebar'

export type SettingsTab = 'general' | 'profile' | 'models'

interface Props {
  tab: SettingsTab
  onTab: (t: SettingsTab) => void
  providers: Provider[]
  theme: Theme
  prefs: Prefs
  profile: Profile
  onTheme: (t: Theme) => void
  onPrefs: (p: Prefs) => void
  onProfile: (p: Profile) => void
  onChange: (list: Provider[]) => void
  onClose: () => void
}

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'Общие' },
  { id: 'profile', label: 'Профиль' },
  { id: 'models', label: 'Модели и ключи' },
]

export function Settings(p: Props) {
  const [list, setList] = useState<Provider[]>(p.providers)
  const [selected, setSelected] = useState<string | null>(p.providers[0]?.id ?? null)
  const current = list.find((x) => x.id === selected) ?? null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [p])

  const commit = (next: Provider[]) => {
    setList(next)
    p.onChange(next)
  }

  const add = (preset: keyof typeof PROVIDER_PRESETS) => {
    const x: Provider = { id: uid(), apiKey: '', ...PROVIDER_PRESETS[preset] }
    commit([...list, x])
    setSelected(x.id)
  }

  const update = (patch: Partial<Provider>) =>
    current && commit(list.map((x) => (x.id === current.id ? { ...x, ...patch } : x)))

  const remove = (id: string) => {
    const next = list.filter((x) => x.id !== id)
    commit(next)
    setSelected(next[0]?.id ?? null)
  }

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Настройки">
        <nav className="modal-nav">
          <h2 className="modal-title">Настройки</h2>
          {TABS.map((t) => (
            <button key={t.id} className={`nav-item ${p.tab === t.id ? 'active' : ''}`} onClick={() => p.onTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="modal-main">
          <header className="modal-head">
            <h3>{TABS.find((t) => t.id === p.tab)?.label}</h3>
            <button className="icon-btn" onClick={p.onClose} aria-label="Закрыть">
              <IconX />
            </button>
          </header>

          {p.tab === 'general' && (
            <div className="form">
              <Row label="Тема">
                <div className="segmented">
                  <button className={p.theme === 'light' ? 'on' : ''} onClick={() => p.onTheme('light')}>
                    <IconSun width={14} height={14} /> Светлая
                  </button>
                  <button className={p.theme === 'dark' ? 'on' : ''} onClick={() => p.onTheme('dark')}>
                    <IconMoon width={14} height={14} /> Тёмная
                  </button>
                </div>
              </Row>
              <Row label="Море в углу" hint="ASCII-рыбки в правом нижнем углу">
                <button
                  role="switch"
                  aria-checked={p.prefs.sea}
                  aria-label="Море в углу"
                  className={`switch ${p.prefs.sea ? 'on' : ''}`}
                  onClick={() => p.onPrefs({ ...p.prefs, sea: !p.prefs.sea })}
                />
              </Row>
            </div>
          )}

          {p.tab === 'profile' && (
            <div className="form">
              <div className="profile-card">
                <span className="avatar avatar-lg">{initials(p.profile.name) || <IconUser width={22} height={22} />}</span>
                <div>
                  <div className="profile-card-name">{p.profile.name.trim() || 'Без имени'}</div>
                  <div className="mute small">Локальный профиль на этом устройстве</div>
                </div>
              </div>
              <Field label="Имя">
                <input
                  value={p.profile.name}
                  placeholder="Как к вам обращаться"
                  onChange={(e) => p.onProfile({ ...p.profile, name: e.target.value })}
                />
              </Field>
            </div>
          )}

          {p.tab === 'models' && (
<div className="modal-body">
          <div className="providers">
            {list.length === 0 && <p className="mute small">Пока подключено только демо.</p>}
            {list.map((x) => (
              <button
                key={x.id}
                className={`provider-item ${x.id === selected ? 'active' : ''}`}
                onClick={() => setSelected(x.id)}
              >
                <span>{x.name}</span>
                <span className="mono mute menu-sub">{x.model}</span>
              </button>
            ))}
            <div className="presets">
              {Object.entries(PROVIDER_PRESETS).map(([k, v]) => (
                <button key={k} className="chip" onClick={() => add(k as keyof typeof PROVIDER_PRESETS)}>
                  <IconPlus width={12} height={12} /> {v.name}
                </button>
              ))}
            </div>
          </div>

          {current ? (
            <div className="form">
              <Field label="Название">
                <input value={current.name} onChange={(e) => update({ name: e.target.value })} />
              </Field>
              <Field label="Протокол">
                <select value={current.kind} onChange={(e) => update({ kind: e.target.value as Provider['kind'] })}>
                  <option value="openai">OpenAI-совместимый</option>
                  <option value="anthropic">Anthropic</option>
                </select>
              </Field>
              <Field label="Base URL">
                <input className="mono" value={current.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} />
              </Field>
              <Field label="Модель">
                <input className="mono" value={current.model} onChange={(e) => update({ model: e.target.value })} />
              </Field>
              <Field label="API-ключ">
                <input
                  className="mono"
                  type="password"
                  autoComplete="off"
                  placeholder="sk-…"
                  value={current.apiKey}
                  onChange={(e) => update({ apiKey: e.target.value })}
                />
              </Field>
              <p className="mute small">Ключ хранится только на этом устройстве.</p>
              <button className="danger-link" onClick={() => remove(current.id)}>
                <IconTrash width={14} height={14} /> Удалить подключение
              </button>
            </div>
          ) : (
            <div className="form form-empty mute">
              Выберите провайдера слева, чтобы подключить модель.
            </div>
          )}
        </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <div>
        <div className="row-label">{label}</div>
        {hint && <div className="mute small">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  )
}
