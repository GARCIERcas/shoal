import { useEffect, useState } from 'react'

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

/** Состояние, которое сохраняется в localStorage. */
export function usePersistent<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw != null) return JSON.parse(raw) as T
    } catch {
      /* битые данные: начинаем с нуля */
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* квота: не критично */
    }
  }, [key, value])
  return [value, setValue] as const
}

export function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

export function relativeDay(ts: number) {
  const d = new Date(ts)
  const today = new Date()
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  if (ts >= start) return 'Сегодня'
  if (ts >= start - 86_400_000) return 'Вчера'
  if (ts >= start - 6 * 86_400_000) return 'На этой неделе'
  return d.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
}
