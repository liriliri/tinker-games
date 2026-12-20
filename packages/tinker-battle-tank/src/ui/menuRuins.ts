/** Menu parallax: back = sparse war-damaged towers; front = blasted wall + tank silhouettes. */

import seedRandom from 'licia/seedRandom'

/** Classic top-down Battle City tank, drawn as a side/front silhouette facing `dir`. */
function drawTank(
  ctx: CanvasRenderingContext2D,
  x: number,
  groundY: number,
  scale: number,
  dir: 1 | -1,
  fill: string,
) {
  ctx.save()
  ctx.translate(x, groundY)
  ctx.scale(dir * scale, scale)
  ctx.fillStyle = fill

  // Tracks
  ctx.fillRect(-11, -7, 22, 5)
  // Hull
  ctx.fillRect(-9, -14, 18, 9)
  // Turret
  ctx.fillRect(-5, -19, 10, 7)
  // Barrel
  ctx.fillRect(4, -17, 14, 3)
  // Hatch bump
  ctx.fillRect(-2, -21, 4, 3)

  ctx.restore()
}

/** Low blasted barrier — concrete chunks with missing sections. */
function paintFrontWall(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fill: string,
  seed: number,
) {
  const rand = seedRandom(seed, 0, 1, true)
  const ground = Math.floor(height * 0.32)
  const baseY = height - ground

  ctx.fillStyle = fill
  ctx.fillRect(0, baseY, width, ground)

  let x = 0
  while (x < width) {
    const roll = rand()

    // Breach / gap in the wall
    if (roll < 0.18) {
      const gap = 24 + rand() * 48
      // Rubble spill into the gap
      const chunks = 2 + Math.floor(rand() * 3)
      for (let i = 0; i < chunks; i++) {
        const cw = 8 + rand() * 18
        const ch = 5 + rand() * 16
        const cx = x + rand() * Math.max(1, gap - cw)
        ctx.fillRect(cx, baseY - ch, cw, ch + 1)
      }
      x += gap
      continue
    }

    const segW = 36 + Math.floor(rand() * 72)
    const span = Math.min(segW, width - x)
    const wallH = 32 + rand() * 44

    // Main wall block with stepped / chipped top
    ctx.beginPath()
    ctx.moveTo(x, baseY + 1)
    const steps = 2 + Math.floor(rand() * 3)
    let px = x
    for (let i = 0; i <= steps; i++) {
      const nx =
        i === steps ? x + span : x + ((i + 0.4 + rand() * 0.5) * span) / steps
      const top = baseY - wallH + rand() * (wallH * 0.28)
      ctx.lineTo(px, top)
      ctx.lineTo(Math.min(nx, x + span), top)
      px = Math.min(nx, x + span)
    }
    ctx.lineTo(x + span, baseY + 1)
    ctx.closePath()
    ctx.fill()

    // Bullet / shell pockmarks (opaque darker bites carved then left as voids)
    if (span > 20 && rand() < 0.7) {
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      const pits = 1 + Math.floor(rand() * 4)
      for (let i = 0; i < pits; i++) {
        const px2 = x + 4 + rand() * (span - 8)
        const py = baseY - 6 - rand() * (wallH * 0.7)
        ctx.beginPath()
        ctx.ellipse(
          px2,
          py,
          1.5 + rand() * 3,
          1.2 + rand() * 2.5,
          0,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
      ctx.restore()
      ctx.fillStyle = fill
    }

    // Cracked vertical split
    if (span > 30 && rand() < 0.35) {
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      const sx = x + span * (0.3 + rand() * 0.4)
      ctx.fillRect(sx, baseY - wallH + 4, 1.5 + rand(), wallH * 0.7)
      ctx.restore()
      ctx.fillStyle = fill
    }

    x += span + (rand() < 0.25 ? 3 + rand() * 8 : 0)
  }

  // Reseal shelf after punches
  ctx.fillStyle = fill
  ctx.fillRect(0, baseY + 2, width, ground)

  // Scattered tank wrecks / survivors along the wall
  const tankCount = Math.max(3, Math.floor(width / 320))
  const used: number[] = []
  for (let i = 0; i < tankCount; i++) {
    let tx = 40 + rand() * (width - 80)
    let tries = 0
    while (used.some((u) => Math.abs(u - tx) < 100) && tries++ < 12) {
      tx = 40 + rand() * (width - 80)
    }
    used.push(tx)
    const dir: 1 | -1 = rand() < 0.5 ? 1 : -1
    const scale = 1.55 + rand() * 0.55
    // Sit slightly into the wall base
    drawTank(ctx, tx, baseY + 1, scale, dir, fill)

    // Optional second wreck nearby, half-buried
    if (rand() < 0.35) {
      const wx = tx + (70 + rand() * 40) * (rand() < 0.5 ? 1 : -1)
      if (wx > 20 && wx < width - 20) {
        drawTank(
          ctx,
          wx,
          baseY + 4,
          1.15 + rand() * 0.3,
          dir === 1 ? -1 : 1,
          fill,
        )
      }
    }
  }
}

/** Distant sparse high-rises with war damage. */
function paintBackTowers(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fill: string,
  seed: number,
) {
  const rand = seedRandom(seed, 0, 1, true)
  const ground = Math.floor(height * 0.22)
  const baseY = height - ground

  ctx.fillStyle = fill
  ctx.fillRect(0, baseY, width, ground)

  // Few towers only — sparse skyline
  const count = Math.max(4, Math.floor(width / 260))
  const slots: number[] = []
  for (let i = 0; i < count; i++) {
    let bx = 40 + rand() * (width - 80)
    let tries = 0
    while (slots.some((s) => Math.abs(s - bx) < 120) && tries++ < 16) {
      bx = 40 + rand() * (width - 80)
    }
    slots.push(bx)

    const w = 34 + rand() * 52
    const h = height * (0.14 + rand() * 0.18)
    const x = bx - w * 0.5

    // Main mass with blunt damaged crown (2–3 ledges)
    ctx.beginPath()
    ctx.moveTo(x, baseY + 1)
    const ledges = 2 + Math.floor(rand() * 2)
    let px = x
    for (let L = 0; L <= ledges; L++) {
      const nx =
        L === ledges ? x + w : x + ((L + 0.35 + rand() * 0.4) * w) / ledges
      const drop = rand() * h * 0.22
      const top = baseY - h + drop
      ctx.lineTo(px, top)
      ctx.lineTo(Math.min(nx, x + w), top)
      px = Math.min(nx, x + w)
    }
    ctx.lineTo(x + w, baseY + 1)
    ctx.closePath()
    ctx.fill()

    // Collapsed corner — reshape silhouette, keep mass solid (no mid-body voids).
    if (rand() < 0.65) {
      const left = rand() < 0.5
      const biteW = w * (0.25 + rand() * 0.35)
      const biteH = h * (0.12 + rand() * 0.22)
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.beginPath()
      if (left) {
        ctx.moveTo(x - 1, baseY - h - 1)
        ctx.lineTo(x + biteW, baseY - h - 1)
        ctx.lineTo(x - 1, baseY - h + biteH)
      } else {
        ctx.moveTo(x + w + 1, baseY - h - 1)
        ctx.lineTo(x + w - biteW, baseY - h - 1)
        ctx.lineTo(x + w + 1, baseY - h + biteH)
      }
      ctx.closePath()
      ctx.fill()
      ctx.restore()
      ctx.fillStyle = fill
    }
  }

  // Low haze of distant rubble between towers
  for (let i = 0; i < width;) {
    const rw = 14 + rand() * 40
    if (rand() > 0.55) {
      const rh = 6 + rand() * 16
      ctx.fillRect(i, baseY - rh, rw * 0.7, rh + 1)
    }
    i += rw
  }

  ctx.fillStyle = fill
  ctx.fillRect(0, baseY + 2, width, ground)
}

function paintStrip(
  width: number,
  height: number,
  seed: number,
  fill: string,
  layer: 'back' | 'front',
): HTMLCanvasElement {
  const strip = document.createElement('canvas')
  strip.width = width
  strip.height = height
  const ctx = strip.getContext('2d')!
  if (layer === 'back') paintBackTowers(ctx, width, height, fill, seed)
  else paintFrontWall(ctx, width, height, fill, seed)
  return strip
}

export class MenuRuins {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private back: HTMLCanvasElement | null = null
  private front: HTMLCanvasElement | null = null
  private raf = 0
  private running = false
  private startMs = 0
  private readonly reduceMotion: boolean
  private readonly onResize: () => void

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2d context unavailable')
    this.ctx = ctx
    this.reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    this.onResize = () => {
      this.layout()
      if (this.running) this.draw(performance.now() - this.startMs)
    }
    window.addEventListener('resize', this.onResize)
    this.layout()
  }

  start() {
    if (this.running) return
    this.running = true
    this.startMs = performance.now()
    requestAnimationFrame(() => {
      if (!this.running) return
      this.layout()
      const loop = (now: number) => {
        if (!this.running) return
        this.draw(now - this.startMs)
        this.raf = requestAnimationFrame(loop)
      }
      this.raf = requestAnimationFrame(loop)
    })
  }

  stop() {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  destroy() {
    this.stop()
    window.removeEventListener('resize', this.onResize)
  }

  private layout() {
    const parent = this.canvas.parentElement
    if (!parent) return
    // The strip is redrawn every frame, so its buffer is capped like the 3D
    // scene's — past 1.5x the extra pixels only cost fill rate.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    const cssW = parent.clientWidth
    const cssH = parent.clientHeight
    if (cssW < 2 || cssH < 2) return

    this.canvas.width = Math.floor(cssW * dpr)
    this.canvas.height = Math.floor(cssH * dpr)
    this.canvas.style.width = `${cssW}px`
    this.canvas.style.height = `${cssH}px`
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const stripW = Math.max(1200, Math.ceil(cssW * 1.6))
    this.back = paintStrip(stripW, cssH, 0xb17d01, '#1b1f26', 'back')
    this.front = paintStrip(
      stripW,
      Math.floor(cssH * 0.68),
      0xc17f42,
      '#0a0c10',
      'front',
    )
  }

  private draw(elapsedMs: number) {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    const ctx = this.ctx
    ctx.clearRect(0, 0, w, h)
    if (!this.back || !this.front) return

    const backSpeed = this.reduceMotion ? 0 : 8
    const frontSpeed = this.reduceMotion ? 0 : 18
    const backX = -((elapsedMs / 1000) * backSpeed) % this.back.width
    const frontX = -((elapsedMs / 1000) * frontSpeed) % this.front.width

    ctx.globalAlpha = 0.9
    this.blit(this.back, backX, 0, h)
    ctx.globalAlpha = 1
    this.blit(this.front, frontX, h - this.front.height, this.front.height)
  }

  private blit(
    strip: HTMLCanvasElement,
    offsetX: number,
    y: number,
    drawH: number,
  ) {
    const w = this.canvas.clientWidth
    let x = offsetX
    while (x > 0) x -= strip.width
    for (; x < w; x += strip.width) {
      this.ctx.drawImage(strip, x, y, strip.width, drawH)
    }
  }
}
