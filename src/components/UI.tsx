import { useState } from 'react'
import { IconCheck, IconCopy } from './Icons'

/** Индикатор работы: три цветные точки. */
export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span className={`spinner ${className}`} role="status" aria-label="работает">
      <i />
      <i />
      <i />
    </span>
  )
}

export function Logo() {
  return (
    <span className="logo">
      <FishMark />
      shoal
    </span>
  )
}

export function FishMark() {
  return <span className="fish-mark mono" aria-hidden="true">∘o&gt;</span>
}

/** Кнопка «Скопировать» с короткой отметкой об успехе. */
export function CopyButton({ text, label = 'Скопировать', className = '' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className={`icon-btn ${className}`}
      title={done ? 'Скопировано' : label}
      aria-label={label}
      onClick={async (e) => {
        e.stopPropagation()
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1400)
        } catch {
          /* буфер обмена недоступен */
        }
      }}
    >
      {done ? <IconCheck width={14} height={14} className="ok" /> : <IconCopy width={14} height={14} />}
    </button>
  )
}
