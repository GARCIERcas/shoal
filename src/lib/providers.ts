import type { Message, Provider, Stage, Step, StepStatus } from '../types'
import { sleep, uid } from './util'

/**
 * Ход агента:
 *  1. reply — короткий текст, как модель поняла задачу;
 *  2. plan  — список шагов;
 *  3. run   — шаги по порядку, вывод каждого копится в своём шаге.
 */
export interface RunHandlers {
  onText: (chunk: string) => void
  onPlan: (steps: Step[]) => void
  onStepStart: (index: number) => void
  onStepText: (index: number, chunk: string) => void
  onStepEnd: (index: number, status: StepStatus) => void
}

export interface RunContext {
  provider: Provider
  history: Message[]
  folders: string[]
  signal: AbortSignal
}

export const DEMO_PROVIDER: Provider = {
  id: 'demo',
  name: 'Демо',
  kind: 'demo',
  baseUrl: '',
  apiKey: '',
  model: 'shoal-demo',
}

export const PROVIDER_PRESETS: Record<string, Omit<Provider, 'id' | 'apiKey'>> = {
  openai: { name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1' },
  anthropic: { name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' },
  openrouter: { name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1' },
  ollama: { name: 'Ollama', kind: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1' },
}

const STAGES: Stage[] = ['plan', 'read', 'edit', 'test']

const baseSystem = (folders: string[]) =>
  [
    'You are shoal, a calm and concise coding agent.',
    folders.length ? `Working folders: ${folders.join(', ')}.` : 'No working folder is selected.',
    'Answer in the language of the user.',
  ].join(' ')

type ChatMsg = { role: 'user' | 'assistant'; content: string }

/** История для модели: у ответов ассистента склеиваем текст и вывод шагов. */
const toChat = (history: Message[]): ChatMsg[] =>
  history
    .map((m) => {
      if (m.role === 'user') return { role: m.role, content: m.content }
      const steps = (m.steps ?? []).filter((s) => s.output.trim())
      const body = [m.content, ...steps.map((s, i) => `Step ${i + 1}. ${s.title}\n${s.output}`)].join('\n\n')
      return { role: m.role, content: body }
    })
    .filter((m) => m.content.trim())

/* ---------- Транспорт ---------- */

/** Читает SSE-поток и отдаёт data-строки. */
async function* sse(res: Response, signal: AbortSignal) {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (!signal.aborted) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line.startsWith('data:')) yield line.slice(5).trim()
    }
  }
}

async function ensureOk(res: Response) {
  if (res.ok) return
  let detail = ''
  try {
    const j = await res.json()
    detail = j?.error?.message ?? JSON.stringify(j)
  } catch {
    detail = res.statusText
  }
  throw new Error(`${res.status} · ${detail}`.trim())
}

async function streamOpenAI(p: Provider, system: string, messages: ChatMsg[], signal: AbortSignal, on: (t: string) => void) {
  const res = await fetch(`${p.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(p.apiKey ? { Authorization: `Bearer ${p.apiKey}` } : {}),
    },
    body: JSON.stringify({ model: p.model, stream: true, messages: [{ role: 'system', content: system }, ...messages] }),
  })
  await ensureOk(res)
  for await (const data of sse(res, signal)) {
    if (data === '[DONE]') break
    try {
      const chunk = JSON.parse(data)?.choices?.[0]?.delta?.content
      if (chunk) on(chunk)
    } catch {
      /* служебная строка */
    }
  }
}

async function streamAnthropic(p: Provider, system: string, messages: ChatMsg[], signal: AbortSignal, on: (t: string) => void) {
  const res = await fetch(`${p.baseUrl.replace(/\/$/, '')}/messages`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': p.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: p.model, max_tokens: 4096, stream: true, system, messages }),
  })
  await ensureOk(res)
  for await (const data of sse(res, signal)) {
    let ev: { type?: string; delta?: { text?: string }; error?: { message?: string } }
    try {
      ev = JSON.parse(data)
    } catch {
      continue
    }
    if (ev.type === 'content_block_delta' && ev.delta?.text) on(ev.delta.text)
    if (ev.type === 'error') throw new Error(ev.error?.message ?? 'stream error')
  }
}

const stream = (p: Provider, system: string, messages: ChatMsg[], signal: AbortSignal, on: (t: string) => void) =>
  p.kind === 'anthropic' ? streamAnthropic(p, system, messages, signal, on) : streamOpenAI(p, system, messages, signal, on)

async function complete(p: Provider, system: string, messages: ChatMsg[], signal: AbortSignal) {
  let out = ''
  await stream(p, system, messages, signal, (t) => (out += t))
  return out
}

/** Достаёт план из ответа модели: JSON-массив или, на крайний случай, нумерованный список. */
export function parsePlan(raw: string): Step[] {
  const mk = (stage: string | undefined, title: string): Step => ({
    id: uid(),
    stage: STAGES.includes(stage as Stage) ? (stage as Stage) : 'read',
    title: title.trim(),
    output: '',
    status: 'pending',
  })
  const json = raw.match(/\[[\s\S]*\]/)
  if (json) {
    try {
      const arr = JSON.parse(json[0]) as unknown[]
      const steps = arr
        .map((x) =>
          typeof x === 'string'
            ? mk(undefined, x)
            : x && typeof x === 'object' && 'title' in x
              ? mk(String((x as { stage?: unknown }).stage ?? ''), String((x as { title: unknown }).title))
              : null,
        )
        .filter((s): s is Step => !!s && !!s.title)
      if (steps.length) return steps.slice(0, 8)
    } catch {
      /* ниже — разбор списком */
    }
  }
  return raw
    .split('\n')
    .map((l) => l.match(/^\s*(?:\d+[.)]|[-*])\s+(.+)/)?.[1])
    .filter((t): t is string => !!t)
    .slice(0, 8)
    .map((t) => mk(undefined, t))
}

async function runModel({ provider, history, folders, signal }: RunContext, h: RunHandlers) {
  const chat = toChat(history)
  const sys = baseSystem(folders)

  // 1. Текст
  let intro = ''
  await stream(
    provider,
    `${sys} First, reply briefly (2-4 sentences) with how you understand the task and your approach. Do not list steps yet.`,
    chat,
    signal,
    (t) => {
      intro += t
      h.onText(t)
    },
  )

  // 2. План
  const planRaw = await complete(
    provider,
    `${sys} Produce an execution plan. Respond with ONLY a JSON array of 2 to 6 objects: {"stage": "plan"|"read"|"edit"|"test", "title": "short imperative step in the user's language"}. No prose.`,
    [...chat, { role: 'assistant', content: intro }, { role: 'user', content: 'Составь план шагов.' }],
    signal,
  )
  const steps = parsePlan(planRaw)
  if (!steps.length) return
  h.onPlan(steps)

  // 3. Шаги по порядку
  const done: string[] = []
  for (let i = 0; i < steps.length; i++) {
    h.onStepStart(i)
    const planText = steps.map((s, j) => `${j + 1}. ${s.title}`).join('\n')
    try {
      await stream(
        provider,
        `${sys} You are executing a plan step by step. Plan:\n${planText}\n\nDo only step ${i + 1}: "${steps[i].title}". Be concise and concrete. Use markdown.`,
        [
          ...chat,
          { role: 'assistant', content: [intro, ...done].join('\n\n') },
          { role: 'user', content: `Выполни шаг ${i + 1}: ${steps[i].title}` },
        ],
        signal,
        (t) => {
          steps[i].output += t
          h.onStepText(i, t)
        },
      )
      done.push(`Step ${i + 1}. ${steps[i].title}\n${steps[i].output}`)
      h.onStepEnd(i, 'done')
    } catch (e) {
      h.onStepEnd(i, signal.aborted ? 'skipped' : 'error')
      throw e
    }
  }
}

/* ---------- Демо ---------- */

function demoScript(prompt: string, folders: string[]) {
  const root = folders[0] ?? '~/project'
  const isTest = /тест|test/.test(prompt.toLowerCase())
  if (isTest) {
    return {
      intro: 'Понял: нужно покрыть модуль авторизации тестами. Сначала посмотрю, что уже есть, потом добавлю недостающие кейсы и прогоню набор.',
      plan: [
        ['read', 'Изучить src/auth и существующие тесты'],
        ['edit', 'Написать тесты для session.ts'],
        ['test', 'Прогнать тесты и посчитать покрытие'],
      ] as [Stage, string][],
      outputs: [
        `Прочитал \`${root}/src/auth/session.ts\` и \`token.ts\`. Тестов у модуля почти нет: один файл на 3 кейса, покрытие 41%.`,
        'Добавил `session.test.ts`:\n\n- создание и продление сессии, 4 кейса\n- истёкший токен и повторный вход, 2 кейса',
        '```\nnpm test -- auth\n14 passed · coverage src/auth 87%\n```',
      ],
    }
  }
  return {
    intro: 'Похоже, токен истекает, а сессия не продлевается в фоне. Найду, где обновляется токен, поправлю расписание и проверю тестами.',
    plan: [
      ['read', 'Найти, где обновляется сессия'],
      ['read', 'Проверить срок жизни токена'],
      ['edit', 'Продлевать сессию до истечения токена'],
      ['test', 'Прогнать тесты auth'],
    ] as [Stage, string][],
    outputs: [
      `Прочитал \`${root}/src/auth/session.ts\`. \`refreshSession()\` вызывается только при загрузке страницы.`,
      'В `token.ts` срок жизни 3600 с. Значит, через час без перезагрузки запросы начинают падать с 401.',
      'Запланировал обновление за 60 секунд до истечения и повтор при ошибке сети с паузой 2, 4 и 8 секунд.\n\n```ts\nconst delay = Math.max(expiresAt - Date.now() - 60_000, 0)\ntimer = setTimeout(refreshSession, delay)\n```',
      '```\nnpm test -- auth\n14 passed\n```\nВсё проходит.',
    ],
  }
}

async function typeOut(text: string, signal: AbortSignal, on: (t: string) => void) {
  for (const t of text.match(/\s+|[^\s]+/g) ?? []) {
    await sleep(12 + Math.random() * 26, signal)
    on(t)
  }
}

async function runDemo({ history, folders, signal }: RunContext, h: RunHandlers) {
  const last = [...history].reverse().find((m) => m.role === 'user')?.content ?? ''
  const s = demoScript(last, folders)
  await sleep(400, signal)
  await typeOut(s.intro, signal, h.onText)
  await sleep(700, signal)
  h.onPlan(s.plan.map(([stage, title]) => ({ id: uid(), stage, title, output: '', status: 'pending' })))
  for (let i = 0; i < s.plan.length; i++) {
    await sleep(500, signal)
    h.onStepStart(i)
    await sleep(500 + Math.random() * 600, signal)
    await typeOut(s.outputs[i], signal, (t) => h.onStepText(i, t))
    h.onStepEnd(i, 'done')
  }
}

export async function runProvider(ctx: RunContext, h: RunHandlers) {
  return ctx.provider.kind === 'demo' ? runDemo(ctx, h) : runModel(ctx, h)
}

/** Стартовая демо-сессия: показывает, как выглядит работа агента. */
export function demoSession() {
  const now = Date.now()
  const folders = ['~/projects/shoal-web']
  const s = demoScript('', folders)
  const steps: Step[] = s.plan.map(([stage, title], i) => ({
    id: `d-s${i}`,
    stage,
    title,
    output: s.outputs[i],
    status: 'done',
    startedAt: now - 3_600_000 + i * 4000,
    endedAt: now - 3_600_000 + i * 4000 + 3100,
  }))
  return {
    id: 'demo-welcome',
    title: 'Сессия истекает посреди работы',
    folders,
    providerId: 'demo',
    createdAt: now - 3_600_000,
    updatedAt: now - 3_600_000,
    messages: [
      { id: 'd1', role: 'user' as const, content: 'Пользователей выкидывает из аккаунта через час работы. Найди причину и почини.' },
      { id: 'd2', role: 'assistant' as const, content: s.intro, steps, phase: 'done' as const, summary: 'done in 18.4s' },
    ],
  }
}

/** Приводит сессии из старого формата (steps с label/detail) к текущему. */
export function migrateSteps(steps: unknown): Step[] | undefined {
  if (!Array.isArray(steps)) return undefined
  return steps.map((s, i) => {
    const o = s as Partial<Step> & { label?: string; detail?: string }
    if (o.id && o.title !== undefined) return o as Step
    return {
      id: `m${i}-${uid()}`,
      stage: o.stage ?? 'read',
      title: o.detail ?? o.label ?? '',
      output: '',
      status: 'done',
    }
  })
}
