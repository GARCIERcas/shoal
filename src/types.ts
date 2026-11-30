export type Theme = 'light' | 'dark'

/** Стадии шага: планирование, чтение, изменение, проверка */
export type Stage = 'plan' | 'read' | 'edit' | 'test'

export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

/** Один пункт плана. Пока не выполнен, он pending; при выполнении копит вывод в output. */
export interface Step {
  id: string
  stage: Stage
  title: string
  output: string
  status: StepStatus
  startedAt?: number
  endedAt?: number
}

/** Ход ответа: сначала текст, потом план, потом шаги по порядку. */
export type Phase = 'reply' | 'plan' | 'run' | 'done'

export interface Message {
  id: string
  role: 'user' | 'assistant'
  /** Для ассистента: вступительный текст, который пишется до плана */
  content: string
  steps?: Step[]
  phase?: Phase
  /** Итоговая строка, например «done in 18.4s» */
  summary?: string
  error?: string
  streaming?: boolean
}

export interface Session {
  id: string
  title: string
  folders: string[]
  providerId: string
  messages: Message[]
  createdAt: number
  updatedAt: number
}

export type ProviderKind = 'demo' | 'openai' | 'anthropic'

export interface Provider {
  id: string
  name: string
  kind: ProviderKind
  /** Для openai-совместимых: https://api.openai.com/v1, http://localhost:11434/v1 и т. п. */
  baseUrl: string
  apiKey: string
  model: string
}

export interface Profile {
  name: string
}

export interface Prefs {
  sea: boolean
}
