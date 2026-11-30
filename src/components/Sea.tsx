import { useEffect, useRef } from 'react'

/**
 * ASCII-море в правом нижнем углу по DESIGN.md §7: рябь из · ∘ o цветом tide,
 * рыбки — серые и белые. Клики не перехватывает.
 */

interface Fish {
  x: number
  y: number
  dir: 1 | -1
  speed: number
  alpha: number
  text: string
  phase: number
  flee: number
  /** true — белая рыбка, false — серая */
  white: boolean
}

const BODIES = ['o>', 'oO>', '∘o>', '·∘oO>', 'o○>', '∘>']
/** Вода по DESIGN.md §7 остаётся цветом tide */
const TIDE = '59,130,246'
/** Серые рыбки: на тёмном фоне светлее, иначе теряются */
const GREY = { light: '110,117,130', dark: '160,166,178' }
/** Белые рыбки: на светлом фоне обводятся серым, чтобы читаться */
const WHITE = { light: '255,255,255', dark: '244,246,250' }
const OUTLINE_LIGHT = '120,128,142'
const STEP = 16
const W = 440
const H = 270
const FLEE_R = 140
const RIPPLE_R = 160
const RIPPLE_MS = 1200

export function Sea() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Рыбки читаются на своей теме: на тёмном фоне серый светлее, белый не проваливается
    let dark = document.documentElement.dataset.theme === 'dark'

    let raf = 0
    let lastDraw = 0
    let lastT = 0
    const mouse = { x: -1e4, y: -1e4 }
    const ripples: { x: number; y: number; t: number }[] = []
    let lastRipple = 0

    // Пара белых на стаю серых: белые держатся чуть ярче, серые тише
    const spawn = (i: number): Fish => {
      const dir = Math.random() < 0.5 ? 1 : -1
      const body = BODIES[i % BODIES.length]
      const text = dir === 1 ? body : [...body].reverse().join('').replace('>', '<')
      const white = i % 3 === 0
      return {
        x: Math.random() * W,
        y: H * 0.3 + Math.random() * H * 0.6,
        dir,
        speed: 18 + Math.random() * 30,
        alpha: white ? 0.55 + Math.random() * 0.3 : 0.3 + Math.random() * 0.25,
        text,
        phase: Math.random() * Math.PI * 2,
        flee: 0,
        white,
      }
    }
    const fish = Array.from({ length: 6 }, (_, i) => spawn(i))

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Гуще к правому нижнему углу, к краям холста сходит на нет
    const corner = (x: number, y: number) => Math.min(1, Math.max(0, (x / W) * 0.6 + (y / H) * 0.9) ** 2)

    const draw = (t: number, dt: number) => {
      ctx.clearRect(0, 0, W, H)
      ctx.font = '12px "JetBrains Mono", ui-monospace, monospace'
      ctx.textBaseline = 'middle'

      for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i].t > RIPPLE_MS) ripples.splice(i, 1)

      for (let gy = STEP / 2; gy < H; gy += STEP) {
        for (let gx = STEP / 2; gx < W; gx += STEP) {
          let v =
            Math.sin(gx * 0.022 + t * 0.0004) +
            Math.sin(gy * 0.03 - t * 0.00033) +
            Math.sin((gx + gy) * 0.014 + t * 0.00021)
          for (const r of ripples) {
            const age = (t - r.t) / RIPPLE_MS
            const d = Math.hypot(gx - r.x, gy - r.y)
            if (Math.abs(d - age * RIPPLE_R) < 9) v += 1.8 * (1 - age)
          }
          const g = v > 1.7 ? 'o' : v > 0.7 ? '∘' : v > -0.3 ? '·' : ''
          if (!g) continue
          ctx.fillStyle = `rgba(${TIDE},${0.16 * 1.6 * corner(gx, gy)})`
          ctx.fillText(g, gx - 3.5, gy)
        }
      }

      for (const f of fish) {
        const dx = f.x - mouse.x
        const dy = f.y - mouse.y
        const near = Math.hypot(dx, dy) < FLEE_R
        f.flee += ((near ? 1 : 0) - f.flee) * Math.min(dt * 4, 1)
        if (near) f.y += Math.sign(dy || 1) * 50 * dt
        f.x += f.dir * f.speed * (1 + 2.5 * f.flee) * dt
        const width = f.text.length * 7.5
        if (f.dir === 1 && f.x > W + 10) f.x = -width
        if (f.dir === -1 && f.x < -width - 10) f.x = W + 4
        f.y = Math.min(Math.max(f.y, H * 0.25), H - 12)
        const bob = Math.sin(t * 0.0012 + f.phase) * 6
        const a = Math.min(f.alpha + f.flee * 0.3, 0.9) * Math.min(1, corner(f.x, f.y) * 1.6 + 0.15)
        if (f.white && !dark) {
          // Белая рыбка на светлом фоне различима по тонкой серой обводке
          ctx.fillStyle = `rgba(${WHITE.light},${a})`
          ctx.lineWidth = 1
          ctx.strokeStyle = `rgba(${OUTLINE_LIGHT},${a * 0.6})`
          ctx.strokeText(f.text, f.x, f.y + bob)
          ctx.fillText(f.text, f.x, f.y + bob)
        } else {
          // Серая — и на светлом, и на тёмном (белая на тёмном тоже читается как светлая)
          ctx.fillStyle = `rgba(${f.white ? WHITE.dark : dark ? GREY.dark : GREY.light},${f.white ? a * 1.4 : a})`
          ctx.fillText(f.text, f.x, f.y + bob)
        }
      }
    }

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || t - lastDraw < 33) return
      const dt = lastT ? Math.min((t - lastT) / 1000, 0.1) : 0
      lastT = t
      lastDraw = t
      draw(t, dt)
    }

    // Тема может смениться на лету: перечитываем её и при остановленном движении перерисовываем
    const themeObserver = new MutationObserver(() => {
      dark = document.documentElement.dataset.theme === 'dark'
      if (reduce) draw(0, 0)
    })
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      if (x < -FLEE_R || y < -FLEE_R) {
        mouse.x = mouse.y = -1e4
        return
      }
      mouse.x = x
      mouse.y = y
      const t = performance.now()
      if (x >= 0 && y >= 0 && t - lastRipple > 200) {
        ripples.push({ x, y, t })
        lastRipple = t
      }
    }

    if (reduce) {
      draw(0, 0)
      document.fonts?.ready.then(() => draw(0, 0))
    } else {
      window.addEventListener('pointermove', onMove, { passive: true })
      raf = requestAnimationFrame(loop)
    }

    return () => {
      cancelAnimationFrame(raf)
      themeObserver.disconnect()
      window.removeEventListener('pointermove', onMove)
    }
  }, [])

  return <canvas ref={ref} className="sea" style={{ width: W, height: H }} aria-hidden />
}
