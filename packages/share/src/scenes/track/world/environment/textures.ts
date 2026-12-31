import {
  paintCanvasTexture,
  makeCanvas,
  ctx2d,
  type Canvas2D,
  type Ctx2D,
  type PaintOptions,
} from 'tinker-share/lib/textures/canvas'
import { chainLinkTexture } from 'tinker-share/textures/materials/chainLink'
import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { makeRng, hashSeed, type Rng } from 'tinker-share/lib/textures/noise'

import { clamp, lerp } from 'tinker-share/lib/math'

import {
  clipTo,
  panelEdge,
  type BoardTexturesOptions,
  type BoardTexturesResult,
  type Sponsor,
} from './common'

export const SPONSORS: Sponsor[] = [
  {
    n: 'APEX',
    s: 'MOTORSPORT',
    bg: '#9e1f28',
    fg: '#f6f2ec',
    ac: '#e8bd3a',
    mark: 0,
  },
  {
    n: 'VELOCE',
    s: 'ENERGY',
    bg: '#173a63',
    fg: '#eef3f9',
    ac: '#f0c23c',
    mark: 1,
  },
  {
    n: 'KRONOS',
    s: 'CHRONOGRAPH',
    bg: '#20242a',
    fg: '#e4e1da',
    ac: '#d4682e',
    mark: 2,
  },
  {
    n: 'NITRO',
    s: 'FUELS',
    bg: '#cbc632',
    fg: '#20220f',
    ac: '#20220f',
    mark: 3,
  },
  {
    n: 'HALCYON',
    s: 'AVIATION',
    bg: '#15776d',
    fg: '#eef7f4',
    ac: '#9adcd0',
    mark: 4,
  },
  {
    n: 'ZENITH',
    s: 'PRIVATE BANK',
    bg: '#e3e0d8',
    fg: '#1d2c4d',
    ac: '#a8262f',
    mark: 5,
  },
  {
    n: 'OCTANE',
    s: 'LUBRICANTS',
    bg: '#4b3072',
    fg: '#f0ecf6',
    ac: '#f0aa46',
    mark: 1,
  },
  {
    n: 'AERON',
    s: 'TYRES',
    bg: '#1c5f94',
    fg: '#eef4f9',
    ac: '#f3f6f8',
    mark: 4,
  },
  {
    n: 'PRIMA',
    s: 'TELECOM',
    bg: '#9c2130',
    fg: '#f4efea',
    ac: '#eccfa6',
    mark: 0,
  },
  {
    n: 'VORTEX',
    s: 'SYSTEMS',
    bg: '#242a30',
    fg: '#e2e8e4',
    ac: '#46b478',
    mark: 2,
  },
  {
    n: 'CIRRUS',
    s: 'CLOUD',
    bg: '#c8762a',
    fg: '#241706',
    ac: '#f7e9d2',
    mark: 3,
  },
  {
    n: 'MERIDIAN',
    s: 'PETROLEUM',
    bg: '#143a56',
    fg: '#d6e6f0',
    ac: '#6cb4d8',
    mark: 5,
  },
  {
    n: 'STRATA',
    s: 'COMPOSITES',
    bg: '#3b4147',
    fg: '#e9ecee',
    ac: '#c8a24a',
    mark: 2,
  },
  {
    n: 'LUMEN',
    s: 'OPTICS',
    bg: '#dedbd2',
    fg: '#26303a',
    ac: '#2f7fb8',
    mark: 4,
  },
  {
    n: 'FORGE',
    s: 'INDUSTRIES',
    bg: '#6d3220',
    fg: '#f2e8de',
    ac: '#e0a04a',
    mark: 3,
  },
  {
    n: 'ATLAS',
    s: 'LOGISTICS',
    bg: '#1f4f3c',
    fg: '#e8f1ec',
    ac: '#e6c552',
    mark: 5,
  },
]

export const DISPLAY =
  '"Helvetica Neue", "Arial Narrow", Helvetica, Arial, sans-serif'

export function drawMark(
  ctx: Ctx2D,
  kind: number,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  accent: string,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.lineCap = 'butt'
  ctx.lineJoin = 'miter'
  if (kind === 0) {
    ctx.fillStyle = fill
    for (let i = 0; i < 3; i++) {
      const y = -r + i * r * 0.72
      ctx.beginPath()
      ctx.moveTo(-r, y + r * 0.44)
      ctx.lineTo(0, y - r * 0.1)
      ctx.lineTo(r, y + r * 0.44)
      ctx.lineTo(r, y + r * 0.72)
      ctx.lineTo(0, y + r * 0.18)
      ctx.lineTo(-r, y + r * 0.72)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = i === 0 ? accent : fill
    }
  } else if (kind === 1) {
    ctx.strokeStyle = fill
    ctx.lineWidth = r * 0.3
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.72, -Math.PI * 0.62, Math.PI * 1.24)
    ctx.stroke()
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 2) {
    ctx.fillStyle = fill
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(-r * 0.34, r * 0.3)
    ctx.lineTo(0, -r * 0.46)
    ctx.lineTo(r * 0.34, r * 0.3)
    ctx.closePath()
    ctx.fill()
  } else if (kind === 3) {
    ctx.fillStyle = fill
    for (let i = 0; i < 4; i++) {
      const w = r * (2.0 - i * 0.34)
      ctx.fillRect(-r + i * r * 0.14, -r + i * r * 0.52, w, r * 0.3)
      if (i === 1) ctx.fillStyle = accent
      if (i === 2) ctx.fillStyle = fill
    }
  } else if (kind === 4) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(-r, r * 0.8)
    ctx.lineTo(0, -r)
    ctx.lineTo(r, r * 0.8)
    ctx.lineTo(r * 0.34, r * 0.8)
    ctx.lineTo(0, -r * 0.12)
    ctx.lineTo(-r * 0.34, r * 0.8)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = accent
    ctx.fillRect(-r * 0.2, r * 0.3, r * 0.4, r * 0.5)
  } else {
    ctx.strokeStyle = fill
    ctx.lineWidth = r * 0.24
    ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6)
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.moveTo(0, -r * 0.52)
    ctx.lineTo(r * 0.4, 0)
    ctx.lineTo(0, r * 0.52)
    ctx.lineTo(-r * 0.4, 0)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

export function fitFont(
  ctx: Ctx2D,
  text: string,
  maxW: number,
  weight: number,
  px: number,
  tracking = 0,
): number {
  let size = px
  for (let guard = 0; guard < 64; guard++) {
    ctx.letterSpacing = `${(tracking * size).toFixed(2)}px`
    ctx.font = `${weight} ${size}px ${DISPLAY}`
    if (ctx.measureText(text).width <= maxW || size <= 7) break
    size -= Math.max(1, Math.round(size * 0.045))
  }
  return size
}

export function panelSheen(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  topAlpha: number,
  bottomAlpha: number,
): void {
  const grad = ctx.createLinearGradient(0, y, 0, y + h)
  grad.addColorStop(0, `rgba(255,255,255,${topAlpha})`)
  grad.addColorStop(0.55, 'rgba(255,255,255,0)')
  grad.addColorStop(1, `rgba(0,0,0,${bottomAlpha})`)
  ctx.fillStyle = grad
  ctx.fillRect(x, y, w, h)
}

/** The layout-2 accent wedge: a diagonal band down the right of the panel. */
function wedgePath(ctx: Ctx2D, w: number, h: number): void {
  ctx.beginPath()
  ctx.moveTo(w * 0.58, 0)
  ctx.lineTo(w, 0)
  ctx.lineTo(w, h)
  ctx.lineTo(w * 0.42, h)
  ctx.closePath()
}

function drawSponsorPanel(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  sp: Sponsor,
  layout: number,
  rng: Rng,
  wordmarkOnly = false,
): void {
  clipTo(ctx, x, y, w, h)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  const g = w * 0.055 // gutter
  ctx.fillStyle = sp.bg
  ctx.fillRect(0, 0, w, h)

  const text = (
    str: string,
    tx: number,
    ty: number,
    weight: number,
    px: number,
    tracking: number,
    colour: string,
    align: 'left' | 'center' | 'right' = 'left',
  ) => {
    const size = fitFont(ctx, str, w - tx - g, weight, px, tracking)
    ctx.fillStyle = colour
    ctx.textAlign = align
    ctx.fillText(str, tx, ty)
    ctx.textAlign = 'left'
    ctx.letterSpacing = '0px'
    return size
  }

  if (wordmarkOnly) {
    const radius = h * 0.31
    drawMark(ctx, sp.mark, g + radius, h * 0.5, radius, sp.fg, sp.ac)
    text(sp.n, g + h * 0.85, h * 0.75, 900, h * 0.72, 0.015, sp.fg)
  } else if (layout === 0) {
    ctx.save()
    ctx.globalAlpha = 0.1
    ctx.fillStyle = sp.fg
    ctx.font = `900 ${h * 1.5}px ${DISPLAY}`
    ctx.textAlign = 'right'
    ctx.fillText(sp.n[0], w - g * 0.4, h * 1.16)
    ctx.restore()
    text(sp.n, g, h * 0.6, 800, h * 0.5, 0.005, sp.fg)
    ctx.fillStyle = sp.ac
    ctx.fillRect(g, h * 0.68, w * 0.42, Math.max(2, h * 0.035))
    text(sp.s, g, h * 0.9, 600, h * 0.16, 0.22, sp.fg)
  } else if (layout === 1) {
    const r = h * 0.26
    drawMark(ctx, sp.mark, g + r, h * 0.5, r, sp.fg, sp.ac)
    ctx.fillStyle = sp.fg
    ctx.globalAlpha = 0.45
    ctx.fillRect(
      g + r * 2 + w * 0.035,
      h * 0.18,
      Math.max(1, w * 0.004),
      h * 0.64,
    )
    ctx.globalAlpha = 1
    const tx = g + r * 2 + w * 0.075
    text(sp.n, tx, h * 0.58, 800, h * 0.42, 0.01, sp.fg)
    text(sp.s, tx, h * 0.84, 600, h * 0.15, 0.2, sp.ac)
  } else if (layout === 2) {
    ctx.fillStyle = sp.ac
    ctx.globalAlpha = 0.92
    wedgePath(ctx, w, h)
    ctx.fill()
    ctx.globalAlpha = 1
    text(sp.n, g, h * 0.64, 800, h * 0.46, 0.005, sp.fg)
    ctx.save()
    wedgePath(ctx, w, h)
    ctx.clip()
    drawMark(ctx, sp.mark, w * 0.78, h * 0.5, h * 0.3, sp.bg, sp.fg)
    ctx.restore()
  } else if (layout === 3) {
    ctx.strokeStyle = sp.fg
    ctx.globalAlpha = 0.55
    ctx.lineWidth = Math.max(2, h * 0.035)
    ctx.strokeRect(g * 0.6, h * 0.11, w - g * 1.2, h * 0.78)
    ctx.globalAlpha = 1
    text(sp.n, w / 2, h * 0.58, 800, h * 0.42, 0.11, sp.fg, 'center')
    text(sp.s, w / 2, h * 0.8, 600, h * 0.13, 0.3, sp.ac, 'center')
  } else if (layout === 4) {
    const bw = w * 0.2
    ctx.fillStyle = sp.ac
    ctx.fillRect(0, 0, bw, h)
    ctx.fillStyle = sp.bg
    ctx.font = `900 ${h * 0.66}px ${DISPLAY}`
    ctx.textAlign = 'center'
    ctx.fillText(sp.n[0], bw / 2, h * 0.72)
    ctx.textAlign = 'left'
    const tx = bw + w * 0.05
    text(sp.n, tx, h * 0.55, 800, h * 0.4, 0.02, sp.fg)
    text(sp.s, tx, h * 0.82, 600, h * 0.155, 0.18, sp.fg)
  } else {
    text(sp.n, g, h * 0.58, 800, h * 0.48, 0.03, sp.fg)
    const sy = h * 0.72,
      sh = h * 0.2
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, sy, w, sh)
    ctx.clip()
    ctx.fillStyle = sp.ac
    for (let i = -1; i * sh * 1.6 < w + sh * 2; i++) {
      const px = i * sh * 1.6
      ctx.beginPath()
      ctx.moveTo(px, sy + sh)
      ctx.lineTo(px + sh * 0.8, sy)
      ctx.lineTo(px + sh * 1.5, sy)
      ctx.lineTo(px + sh * 0.7, sy + sh)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
    drawMark(ctx, sp.mark, w - g - h * 0.24, h * 0.34, h * 0.22, sp.fg, sp.ac)
  }

  panelSheen(ctx, 0, 0, w, h, 0.13, 0.2)
  ctx.fillStyle = `rgba(0,0,0,${(0.02 + rng() * 0.05).toFixed(3)})`
  ctx.fillRect(0, 0, w, h)
  panelEdge(ctx, w, h)
  ctx.fillStyle = 'rgba(0,0,0,0.30)'
  ctx.fillRect(0, h - Math.max(2, h * 0.03), w, Math.max(2, h * 0.03))
  ctx.restore()
}

function drawUtilityPanel(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: number,
  rng: Rng,
): void {
  clipTo(ctx, x, y, w, h)
  if (kind === 0) {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#9ba2a8')
    g.addColorStop(0.5, '#b6bcc2')
    g.addColorStop(1, '#7f868c')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(40,46,52,0.42)'
    for (const fy of [0.22, 0.5, 0.78])
      ctx.fillRect(0, h * fy, w, Math.max(2, h * 0.045))
    ctx.fillStyle = 'rgba(255,255,255,0.20)'
    for (const fy of [0.3, 0.58, 0.86])
      ctx.fillRect(0, h * fy, w, Math.max(1, h * 0.02))
    ctx.fillStyle = 'rgba(30,34,38,0.30)'
    for (let i = 0; i * h * 1.1 < w; i++)
      ctx.fillRect(i * h * 1.1, 0, Math.max(2, h * 0.02), h)
  } else if (kind === 1) {
    ctx.fillStyle = '#5a6167'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#3d4349'
    ctx.fillRect(w * 0.06, h * 0.1, w * 0.88, h * 0.8)
    ctx.strokeStyle = 'rgba(190,198,206,0.55)'
    ctx.lineWidth = Math.max(1, h * 0.014)
    for (let i = 0; i < 26; i++) {
      const px = w * 0.06 + (i / 25) * w * 0.88
      ctx.beginPath()
      ctx.moveTo(px, h * 0.1)
      ctx.lineTo(px - h * 0.3, h * 0.9)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(px, h * 0.1)
      ctx.lineTo(px + h * 0.3, h * 0.9)
      ctx.stroke()
    }
    ctx.strokeStyle = '#c2c8ce'
    ctx.lineWidth = Math.max(2, h * 0.055)
    ctx.strokeRect(w * 0.06, h * 0.1, w * 0.88, h * 0.8)
    ctx.fillStyle = '#20242a'
    for (const fy of [0.22, 0.72])
      ctx.fillRect(w * 0.03, h * fy, w * 0.05, h * 0.1)
    ctx.fillStyle = '#e8c21c'
    ctx.fillRect(w * 0.44, h * 0.4, w * 0.12, h * 0.2)
  } else if (kind === 2) {
    ctx.fillStyle = '#2b3036'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#0b0d10'
    ctx.fillRect(w * 0.16, h * 0.16, w * 0.68, h * 0.66)
    ctx.fillStyle = '#171b20'
    ctx.beginPath()
    ctx.ellipse(w * 0.5, h * 0.5, h * 0.28, h * 0.28, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(150,160,170,0.5)'
    ctx.lineWidth = Math.max(1, h * 0.03)
    ctx.beginPath()
    ctx.ellipse(w * 0.5, h * 0.5, h * 0.28, h * 0.28, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(210,220,230,0.16)'
    ctx.beginPath()
    ctx.ellipse(w * 0.44, h * 0.4, h * 0.09, h * 0.07, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#c7ccd1'
    ctx.fillRect(w * 0.16, h * 0.82, w * 0.68, h * 0.05)
  } else {
    const bg = ['#16202b', '#1d2a20', '#2a1e26'][Math.floor(rng() * 3)]
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(230,238,246,0.94)'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'center'
    fitFont(ctx, 'FORMULA GP', w * 0.8, 800, h * 0.42, 0.16)
    ctx.fillText('FORMULA GP', w / 2, h * 0.56)
    ctx.letterSpacing = '0px'
    ctx.fillStyle = 'rgba(230,238,246,0.55)'
    ctx.font = `600 ${Math.round(h * 0.15)}px ${DISPLAY}`
    ctx.fillText('GRAND PRIX CIRCUIT', w / 2, h * 0.8)
    ctx.fillStyle = 'rgba(230,238,246,0.30)'
    ctx.fillRect(w * 0.3, h * 0.62, w * 0.4, Math.max(1, h * 0.02))
  }
  panelSheen(ctx, 0, 0, w, h, 0.1, 0.22)
  panelEdge(ctx, w, h)
  ctx.restore()
}

/**
 * `aspect` is the WORLD width/height of one panel; the caller maps exactly
 * `panels` panels across `panels * aspect * boardHeight` metres. Widths use
 * seeded multipliers (0.62, 1.0, 1.42) renormalised to sum to `panels`, and
 * panels are never mirrored, so every wordmark reads from the racing surface;
 * near-white type makes minified sponsor panels read as blank white slabs, so a
 * tiny second texture, one flat colour per panel, cross-fades in with distance.
 */
export function boardTextures(
  key: string,
  opts: BoardTexturesOptions = {},
): BoardTexturesResult {
  return assets.get<BoardTexturesResult>(
    `${key}::boards`,
    () => {
      const { panels = 8, aspect = 4, seed = 7, height = 128, mix = 0 } = opts
      const pw = Math.round(height * aspect)
      const rngW = makeRng(hashSeed(`${key}-widths`, seed))
      const mult: number[] = []
      let total = 0
      for (let i = 0; i < panels; i++) {
        const m = mix ? [0.62, 1.0, 1.0, 1.42][Math.floor(rngW() * 4)] : 1
        mult.push(m)
        total += m
      }
      for (let i = 0; i < panels; i++) mult[i] *= panels / total

      const W = pw * panels
      const cv = makeCanvas(W, height)
      const ctx = ctx2d(cv, true)
      const bounds: [number, number][] = []
      {
        const rng = makeRng(hashSeed(key, seed))
        const order = SPONSORS.map((s, i) => ({ s, k: rng() + i * 1e-4 }))
          .sort((a, b) => a.k - b.k)
          .map((o) => o.s)
        const used: number[] = []
        let x = 0,
          adIdx = 0
        for (let i = 0; i < panels; i++) {
          const pwi = mult[i] * pw
          if (!opts.preserveArtwork) bounds.push([x, x + pwi])
          if (mix && rng() < mix && i > 0 && i < panels - 1) {
            drawUtilityPanel(ctx, x, 0, pwi, height, Math.floor(rng() * 4), rng)
            used.push(-1)
            x += pwi
            continue
          }
          const sp =
            opts.sponsor === undefined
              ? order[adIdx++ % order.length]
              : SPONSORS[opts.sponsor % SPONSORS.length]
          // Never repeat a layout back-to-back — a repeated strip reads as one tiled texture.
          let lay = Math.floor(rng() * 6)
          if (lay === used[i - 1]) lay = (lay + 1 + Math.floor(rng() * 5)) % 6
          used.push(lay)
          drawSponsorPanel(
            ctx,
            x,
            0,
            pwi,
            height,
            sp,
            lay,
            rng,
            opts.wordmarkOnly,
          )
          x += pwi
        }
      }

      const dom: string[] = []
      for (let i = 0; i < bounds.length; i++) {
        const [x0, x1] = bounds[i]
        const sx = Math.max(0, Math.round(x0) + 2)
        const sw = Math.max(1, Math.round(x1 - x0) - 4)
        const d = ctx.getImageData(sx, 2, sw, height - 4).data
        const rgb555 = (p: number): number =>
          ((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3)
        const hist = new Map<number, number>()
        for (let p = 0; p < d.length; p += 4) {
          const q = rgb555(p)
          hist.set(q, (hist.get(q) || 0) + 1)
        }
        let best = 0,
          bestN = -1,
          second = 0,
          secondN = -1
        for (const [q, v] of hist) {
          if (v > bestN) {
            second = best
            secondN = bestN
            bestN = v
            best = q
          } else if (v > secondN) {
            secondN = v
            second = q
          }
        }
        const meanOf = (bucket: number): [number, number, number] => {
          let r = 0,
            g = 0,
            b = 0,
            nn = 0
          for (let p = 0; p < d.length; p += 4) {
            if (rgb555(p) !== bucket) continue
            r += d[p]
            g += d[p + 1]
            b += d[p + 2]
            nn++
          }
          return nn ? [r / nn, g / nn, b / nn] : [128, 128, 128]
        }
        let c0: [number, number, number] = meanOf(best)
        const lum = (0.2126 * c0[0] + 0.7152 * c0[1] + 0.0722 * c0[2]) / 255
        if (lum > 0.74) {
          const c1 = meanOf(second)
          const t = clamp((lum - 0.74) / 0.2, 0, 1) * 0.55
          c0 = [
            lerp(c0[0], c1[0], t),
            lerp(c0[1], c1[1], t),
            lerp(c0[2], c1[2], t),
          ]
        }
        dom.push(
          `rgb(${Math.round(c0[0])},${Math.round(c0[1])},${Math.round(c0[2])})`,
        )
      }

      const map = new THREE.CanvasTexture(cv)
      map.colorSpace = THREE.SRGBColorSpace
      map.wrapS = THREE.RepeatWrapping
      map.wrapT = THREE.ClampToEdgeWrapping
      map.anisotropy = 16

      /**
       * Explicit mip chain: levels 0–2 are honest downsamples; each later level
       * cross-fades toward the flat ground colour, reaching it by level 5.
       */
      const levels = Math.floor(Math.log2(Math.max(W, height))) + 1
      const mips: Canvas2D[] = [cv]
      let src = cv
      for (let l = 1; l < levels; l++) {
        const lw = Math.max(1, Math.floor(W / 2 ** l))
        const lh = Math.max(1, Math.floor(height / 2 ** l))
        const outc = makeCanvas(lw, lh)
        const oc = ctx2d(outc)
        oc.imageSmoothingEnabled = true
        oc.imageSmoothingQuality = 'high'
        // Halve the PREVIOUS LEVEL, not a parallel pure chain: 12 MB vs 35 MB.
        oc.drawImage(src, 0, 0, lw, lh)
        const a = opts.preserveArtwork ? 0 : clamp((l - 2) / 2.2, 0, 1)
        if (a > 0) {
          oc.globalAlpha = a
          for (let i = 0; i < bounds.length; i++) {
            const x0 = (bounds[i][0] / W) * lw,
              x1 = (bounds[i][1] / W) * lw
            oc.fillStyle = dom[i]
            oc.fillRect(Math.floor(x0), 0, Math.ceil(x1 - x0) + 1, lh)
          }
          oc.globalAlpha = 1
        }
        mips.push(outc)
        src = outc
      }
      Object.assign(map, { mipmaps: mips })
      map.generateMipmaps = false
      map.needsUpdate = true

      if (opts.preserveArtwork) return { map }

      const TW = 1024
      const tv = makeCanvas(TW, 4)
      const tctx = ctx2d(tv)
      for (let i = 0; i < bounds.length; i++) {
        const [x0, x1] = bounds[i]
        tctx.fillStyle = dom[i]
        tctx.fillRect(
          Math.round((x0 / W) * TW),
          0,
          Math.ceil(((x1 - x0) / W) * TW) + 1,
          4,
        )
      }
      const tint = new THREE.CanvasTexture(tv)
      tint.colorSpace = THREE.SRGBColorSpace
      tint.wrapS = THREE.RepeatWrapping
      tint.wrapT = THREE.ClampToEdgeWrapping
      tint.generateMipmaps = false
      tint.minFilter = THREE.LinearFilter
      tint.magFilter = THREE.LinearFilter
      tint.needsUpdate = true

      return { map, tint }
    },
    disposeBoardTextures,
  )
}

export function disposeBoardTextures({ map, tint }: BoardTexturesResult): void {
  map.dispose()
  tint?.dispose()
}

// Both faces use the same ribbon. Keep the sponsor UVs on the front and
// tile the sheet metal independently on the back.
export function hoardingMaterial(
  key: string,
  opts: BoardTexturesOptions,
  backing: THREE.Texture,
) {
  return assets.material(`${key}/hoarding`, () => {
    const m = new THREE.MeshStandardMaterial({
      map: boardTextures(key, opts).map,
      roughness: 0.52,
      metalness: 0.02,
      envMapIntensity: 0.85,
      side: THREE.DoubleSide,
      shadowSide: THREE.BackSide,
    })
    m.userData.trackBoard = true
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uHoardBack = { value: backing }
      shader.uniforms.uHoardRepeat = { value: backing.repeat }
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec2 uHoardRepeat;
          varying vec2 vHoardBackUv;`,
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          vHoardBackUv = uv * uHoardRepeat;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uHoardBack;
          varying vec2 vHoardBackUv;`,
        )
        .replace(
          '#include <map_fragment>',
          `
          diffuseColor *= gl_FrontFacing
            ? texture2D(map, vMapUv)
            : texture2D(uHoardBack, vHoardBackUv);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = gl_FrontFacing ? roughness : 0.78;',
        )
        .replace(
          '#include <metalnessmap_fragment>',
          'float metalnessFactor = gl_FrontFacing ? metalness : 0.25;',
        )
    }
    m.customProgramCacheKey = () => 'apex-hoarding'
    return m
  })
}

export function boardMaterial(
  matKey: string,
  texKey: string,
  opts: BoardTexturesOptions,
  extra: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  return assets.material(matKey, () => {
    const b = boardTextures(texKey, opts)
    const m = new THREE.MeshStandardMaterial({
      map: b.map,
      roughness: 0.52,
      metalness: 0.02,
      envMapIntensity: 0.85,
      side: THREE.FrontSide,
      ...extra,
    })
    m.userData.trackBoard = true
    if (!b.tint) return m
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uBoardTint = { value: b.tint }
      shader.uniforms.uBoardPanels = { value: opts.panels ?? 8 }
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uBoardTint;\nuniform float uBoardPanels;',
        )
        .replace(
          '#include <map_fragment>',
          `
          #include <map_fragment>
          {
            /**
             * THE LOD QUANTITY IS SCREEN PIXELS PER PANEL, not texels per pixel:
             * a panel is gone by ~20 px on screen.
            */
            float apexPx = 1.0 / max( 1e-6,
              length( vec2( dFdx( vMapUv.x ), dFdy( vMapUv.x ) ) ) * uBoardPanels );
            float apexFar = 1.0 - smoothstep( 20.0, 62.0, apexPx );
            vec4 apexTint = texture2D( uBoardTint, vec2( vMapUv.x, 0.5 ) );
            diffuseColor.rgb = mix( diffuseColor.rgb, apexTint.rgb, apexFar );
          }`,
        )
    }
    m.customProgramCacheKey = () => 'apex-board-lod'
    return m
  })
}

export function trackPaintTexture(
  key: string,
  sp: Sponsor,
): THREE.CanvasTexture<Canvas2D> {
  return canvasTexture(
    key,
    1024,
    256,
    (ctx: Ctx2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = sp.fg
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      fitFont(ctx, sp.n, w * 0.92, 800, h * 0.72, 0.02)
      ctx.fillText(sp.n, w / 2, h * 0.52)
      ctx.letterSpacing = '0px'
      const r = makeRng(hashSeed(key, 3))
      ctx.globalCompositeOperation = 'destination-out'
      for (let i = 0; i < 900; i++) {
        const rad = 1 + r() * 7
        ctx.globalAlpha = 0.06 + r() * 0.35
        ctx.beginPath()
        ctx.arc(r() * w, r() * h, rad, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export function canvasTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: Ctx2D, w: number, h: number) => void,
  o: PaintOptions = {},
): THREE.CanvasTexture<Canvas2D> {
  return assets.texture(key, () =>
    paintCanvasTexture(w, h, draw, { ...o, anisotropy: 8 }),
  )
}
export function fenceTexture() {
  return assets.texture('env/fenceTex', chainLinkTexture)
}
export function signTexture(
  key: string,
  draw: (ctx: Ctx2D, w: number, h: number) => void,
): THREE.CanvasTexture<Canvas2D> {
  return canvasTexture(key, 512, 256, draw, {
    wrapS: THREE.ClampToEdgeWrapping,
  })
}

export function flagTexture() {
  return canvasTexture(
    'env/flags',
    512,
    128,
    (ctx: Ctx2D, w: number, h: number) => {
      const cw = w / 4
      ctx.fillStyle = '#e0c422'
      ctx.fillRect(0, 0, cw, h)
      ctx.fillStyle = '#2b53a4'
      ctx.fillRect(cw, 0, cw, h)
      ctx.fillStyle = '#eeeeea'
      ctx.fillRect(cw * 2, 0, cw, h)
      ctx.fillStyle = '#141414'
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if ((x + y) % 2)
            ctx.fillRect(cw * 2 + (x * cw) / 8, (y * h) / 8, cw / 8, h / 8)
        }
      }
      ctx.fillStyle = '#b02b30'
      ctx.fillRect(cw * 3, 0, cw, h)
      ctx.fillStyle = '#eeeeea'
      ctx.fillRect(cw * 3, h * 0.38, cw, h * 0.24)
      for (let c = 0; c < 4; c++) {
        const x0 = c * cw
        ctx.fillStyle = 'rgba(0,0,0,0.22)'
        ctx.fillRect(x0, 0, cw, 4)
        ctx.fillRect(x0, h - 5, cw, 5)
        ctx.fillStyle = 'rgba(0,0,0,0.16)'
        ctx.fillRect(x0, 0, 6, h)
        ctx.fillStyle = 'rgba(250,250,246,0.22)'
        ctx.fillRect(x0 + 6, 0, 2, h)
        ctx.fillStyle = 'rgba(255,255,255,0.20)'
        for (let sx = x0 + 3; sx < x0 + cw - 3; sx += 7) {
          ctx.fillRect(sx, 6, 3, 1)
          ctx.fillRect(sx, h - 8, 3, 1)
        }
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}
