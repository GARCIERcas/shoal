import { Fragment, type ReactNode } from 'react'

/** Небольшой безопасный рендер markdown: абзацы, списки, `код`, **жирный**, блоки ```. Без innerHTML. */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let last = 0
  let m: RegExpExecArray | null
  let n = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    out.push(
      tok.startsWith('`') ? (
        <code key={`${key}-${n++}`}>{tok.slice(1, -1)}</code>
      ) : (
        <strong key={`${key}-${n++}`}>{tok.slice(2, -2)}</strong>
      ),
    )
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const parts = text.split(/```/)
  parts.forEach((part, pi) => {
    if (pi % 2 === 1) {
      const nl = part.indexOf('\n')
      const lang = nl > 0 ? part.slice(0, nl).trim() : ''
      const code = nl > 0 ? part.slice(nl + 1) : part
      blocks.push(
        <pre className="code" key={`c${pi}`}>
          {lang && <span className="code-lang mono">{lang}</span>}
          <code>{code.replace(/\n$/, '')}</code>
        </pre>,
      )
      return
    }
    part
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean)
      .forEach((b, bi) => {
        const key = `${pi}-${bi}`
        const lines = b.split('\n')
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          blocks.push(
            <ul key={key}>
              {lines.map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*[-*]\s+/, ''), `${key}-${li}`)}</li>
              ))}
            </ul>,
          )
        } else {
          blocks.push(
            <p key={key}>
              {lines.map((l, li) => (
                <Fragment key={li}>
                  {li > 0 && <br />}
                  {inline(l, `${key}-${li}`)}
                </Fragment>
              ))}
            </p>,
          )
        }
      })
  })
  return <div className="md">{blocks}</div>
}
