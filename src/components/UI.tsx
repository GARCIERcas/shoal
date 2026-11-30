import { useState } from 'react'
import type { Stage } from '../types'
import { IconCheck, IconCopy } from './Icons'

/** Общие мелкие элементы интерфейса. Мотив рыбки из DESIGN.md здесь не используется: он только в море (Sea.tsx). */

export const STAGE_LABEL: Record<Stage, string> = { plan: 'план', read: 'чтение', edit: 'правка', test: 'проверка' }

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
      <span className="logo-dot" aria-hidden />
      shoal
    </span>
  )
}

/** Метка стадии шага: цветная таблетка. */
export function StageTag({ stage }: { stage: Stage }) {
  return <span className={`stage-tag stage-${stage}`}>{STAGE_LABEL[stage]}</span>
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
