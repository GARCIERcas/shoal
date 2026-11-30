import { useEffect, useRef, useState } from 'react'
import type { Provider } from '../types'
import { pickFolders } from '../lib/platform'
import { folderName } from '../lib/util'
import { IconArrowUp, IconCheck, IconChevron, IconFolder, IconPlus, IconStop, IconX } from './Icons'

interface Props {
  providers: Provider[]
  providerId: string
  folders: string[]
  running: boolean
  busy: boolean
  onSend: (text: string) => void
  onStop: () => void
  onChangeFolders: (f: string[]) => void
  onChangeProvider: (id: string) => void
  onOpenSettings: () => void
}

export function Composer(p: Props) {
  const [text, setText] = useState('')
  const [menu, setMenu] = useState(false)
  const ta = useRef<HTMLTextAreaElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const provider = p.providers.find((x) => x.id === p.providerId) ?? p.providers[0]

  useEffect(() => {
    ta.current?.focus()
  }, [])

  // Авторост поля ввода
  useEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [text])

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menu])

  const submit = () => {
    const t = text.trim()
    if (!t || p.busy) return
    p.onSend(t)
    setText('')
  }

  const addFolders = async () => {
    const picked = await pickFolders()
    if (picked.length) p.onChangeFolders([...new Set([...p.folders, ...picked])])
  }

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={ta}
          rows={1}
          value={text}
          placeholder={p.folders.length ? `Задача для ${folderName(p.folders[0])}` : 'Опишите задачу'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          aria-label="Сообщение"
        />
        <div className="composer-bar">
          <div className="folders">
            {p.folders.map((f) => (
              <span className="folder-chip mono" key={f} title={f}>
                <IconFolder width={13} height={13} />
                {folderName(f)}
                <button
                  aria-label={`Убрать ${f}`}
                  onClick={() => p.onChangeFolders(p.folders.filter((x) => x !== f))}
                >
                  <IconX width={11} height={11} />
                </button>
              </span>
            ))}
            <button className="ghost-btn" onClick={addFolders} title="Добавить рабочую папку">
              {p.folders.length ? <IconPlus width={14} height={14} /> : <IconFolder width={14} height={14} />}
              {p.folders.length === 0 && <span>Папка</span>}
            </button>
          </div>

          <div className="composer-right">
            <div className="model" ref={menuRef}>
              <button className="ghost-btn mono" onClick={() => setMenu((v) => !v)} aria-haspopup="listbox" aria-expanded={menu}>
                <span className="model-name">{provider?.kind === 'demo' ? 'демо' : provider?.model}</span>
                <IconChevron width={13} height={13} />
              </button>
              {menu && (
                <div className="menu" role="listbox">
                  {p.providers.map((x) => (
                    <button
                      key={x.id}
                      role="option"
                      aria-selected={x.id === p.providerId}
                      className="menu-item"
                      onClick={() => {
                        p.onChangeProvider(x.id)
                        setMenu(false)
                      }}
                    >
                      <span>
                        {x.name}
                        <span className="mono mute menu-sub">{x.kind === 'demo' ? 'без сети' : x.model}</span>
                      </span>
                      {x.id === p.providerId && <IconCheck width={14} height={14} className="tide" />}
                    </button>
                  ))}
                  <div className="menu-sep" />
                  <button
                    className="menu-item mute"
                    onClick={() => {
                      setMenu(false)
                      p.onOpenSettings()
                    }}
                  >
                    Подключить модель…
                  </button>
                </div>
              )}
            </div>

            {p.running ? (
              <button className="send" onClick={p.onStop} title="Остановить" aria-label="Остановить">
                <IconStop />
              </button>
            ) : (
              <button className="send" onClick={submit} disabled={!text.trim() || p.busy} title="Отправить (Enter)" aria-label="Отправить">
                <IconArrowUp />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="hint mono">Enter — отправить · Shift Enter — новая строка</p>
    </div>
  )
}
