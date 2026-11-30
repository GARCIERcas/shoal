export type Theme = 'light' | 'dark'

export interface ToolActivity {
  kind: 'tool'
  id: string
  title: string
  detail?: string
  output: string
  status: 'running' | 'done' | 'error' | 'stopped'
}

export type MessagePart = { kind: 'text'; text: string } | ToolActivity

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  parts?: MessagePart[]
  demo?: boolean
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
