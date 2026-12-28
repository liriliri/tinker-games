import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import { makeRng } from '../../../lib/textures/noise'

export type LeafKind = 'oak' | 'ash' | 'aspen' | 'pine'

type BroadleafKind = Exclude<LeafKind, 'pine'>

interface LeafStyle {
  seed: number
  /** Red offset subtracted from green channel. */
  rShift: number
  /** Blue offset subtracted from green channel. */
  bShift: number
  /** Base brightness range for leaf clusters (sRGB 0-255 green channel). */
  baseLum: number
  clusterCount: number
  clusterRadius: number
  spreadX: number
  spreadY: number
  holeCount: number
}

const LEAF_STYLES: Record<BroadleafKind, LeafStyle> = {
  oak: {
    seed: 8537,
    rShift: 26,
    bShift: 44,
    baseLum: 76,
    clusterCount: 8,
    clusterRadius: 26,
    spreadX: 132,
    spreadY: 108,
    holeCount: 850,
  },
  ash: {
    seed: 14197,
    rShift: 20,
    bShift: 48,
    baseLum: 92,
    clusterCount: 8,
    clusterRadius: 24,
    spreadX: 130,
    spreadY: 118,
    holeCount: 920,
  },
  aspen: {
    seed: 22483,
    rShift: 14,
    bShift: 52,
    baseLum: 106,
    clusterCount: 7,
    clusterRadius: 23,
    spreadX: 118,
    spreadY: 126,
    holeCount: 880,
  },
}

const SIZE = 384
const GOLDEN_ANGLE = 2.39996
const TAU = Math.PI * 2

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.floor(v)))
}

function drawTwig(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  color: string,
) {
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()
}

function paintLeafCanvas(kind: BroadleafKind): HTMLCanvasElement {
  const style = LEAF_STYLES[kind]
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  const rng = makeRng(style.seed)

  const colorOf = (lum: number) => {
    const g = clampByte(lum)
    const r = clampByte(lum - style.rShift)
    const b = clampByte(lum - style.bShift)
    return `rgb(${r},${g},${b})`
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(6, 6, SIZE - 12, SIZE - 12)
  ctx.clip()
  ctx.translate(SIZE / 2, SIZE / 2)
  ctx.scale(0.94, 0.94)
  ctx.translate(-SIZE / 2, -SIZE / 2)

  // Scatter primary foliage clusters along the golden angle and connect with twigs.
  const lobes: { x: number; y: number; rad: number; d: number }[] = []
  for (let h = 0; h < style.clusterCount; h++) {
    const a = h * GOLDEN_ANGLE + style.seed * 0.01
    const dist = 0.56 + 0.44 * rng()
    const cx = 186 + Math.cos(a) * dist * style.spreadX
    const cy = 158 + Math.sin(a) * dist * style.spreadY
    const forkX = 192 + (cx - 192) * 0.42 + rng() * 28 - 14
    const forkY = 250 + rng() * 32
    drawTwig(ctx, 192, 326, forkX, forkY, 3.5 + rng() * 5, '#353126')

    for (let m = 0; m < 9; m++) {
      const ma = m * GOLDEN_ANGLE + rng() * 0.51
      const md = 14 + rng() * 48
      const x = cx + Math.cos(ma) * md
      const y = cy + Math.sin(ma) * md
      const rad = style.clusterRadius * (rng() * 0.78 + 0.62)
      if (
        x < rad * 1.25 ||
        x > SIZE - rad * 1.25 ||
        y < rad * 1.25 ||
        y > 336
      ) {
        continue
      }
      const midX = forkX + (x - forkX) * 0.58
      const midY = forkY + (y - forkY) * 0.49 + 14
      drawTwig(ctx, forkX, forkY, midX, midY, 1.2 + rng() * 2.8, '#3c392b')
      drawTwig(ctx, midX, midY, x, y, 1.0 + rng() * 1.6, '#494534')
      lobes.push({ x, y, rad, d: rng() * 0.74 + h * 0.14 })
    }
  }

  // Paint back-to-front with dark backing ellipses and layered leaf dabs.
  lobes.sort((a, b) => a.d - b.d)
  for (const lobe of lobes) {
    const base =
      style.baseLum + 10 * lobe.d + (1 - lobe.y / 300) * 34 + 18 * rng()
    for (let k = 0; k < 18; k++) {
      const a = k * GOLDEN_ANGLE + rng()
      const r = lobe.rad * Math.sqrt(rng())
      const px = lobe.x + r * Math.cos(a)
      const py = lobe.y + r * Math.sin(a)
      const jr = lobe.rad * (0.25 + 0.35 * rng())
      const lum = base + ((lobe.y - py) / lobe.rad) * 24 + rng() * 16

      ctx.fillStyle = colorOf(lum - 20)
      ctx.beginPath()
      ctx.ellipse(px, py, jr * 0.92, jr * 0.74, a * 0.72, 0, TAU)
      ctx.fill()

      for (let d = 0; d < 21; d++) {
        const da = d * GOLDEN_ANGLE
        const dr = jr * (0.42 + rng() * 0.98)
        const lx = px + Math.sin(da) * dr
        const ly = py + Math.cos(da) * dr
        ctx.fillStyle = colorOf(lum + 38 * rng() - 16 + (py - ly) * 1.05)
        ctx.fillRect(lx, ly, 1.8 + rng() * 4.5, 1.6 + rng() * 3.4)
      }
    }
  }

  // Punch out organic alpha stipple holes so sunlight filters through the crown.
  ctx.globalCompositeOperation = 'destination-out'
  for (let h = 0; h < style.holeCount; h++) {
    const hx = 30 + rng() * (SIZE - 60)
    const hy = 24 + rng() * (SIZE - 88)
    ctx.fillStyle = h % 3 ? '#000d' : '#0008'
    for (let p = 0; p < 4; p++) {
      ctx.fillRect(
        hx + rng() * 12,
        hy + rng() * 13,
        rng() * 5 + 1,
        rng() * 4 + 1,
      )
    }
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.restore()
  return canvas
}

function paintPineCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  const rng = makeRng(31729)
  const baseX = SIZE / 2
  const baseY = SIZE - 26
  const shootLength = 285

  // Paint tapered needles pointing toward the tip of each shoot.
  function spray(x: number, y: number, angle: number, length: number) {
    const dx = Math.sin(angle)
    const dy = -Math.cos(angle)
    drawTwig(ctx, x, y, x + dx * length, y + dy * length, 3, '#554932')
    for (let i = 0; i < length * 0.8; i++) {
      const t = rng()
      const rootX = x + dx * length * t
      const rootY = y + dy * length * t
      const side = i % 2 === 0 ? -1 : 1
      const yaw = angle + side * (0.34 + rng() * 0.9)
      const reach = (17 + rng() * 33) * (1 - 0.48 * t)
      const green = Math.round(55 + rng() * 62 + 12 * t)
      ctx.fillStyle = `rgb(${green - 28},${green},${green - 21})`
      ctx.beginPath()
      ctx.moveTo(rootX - 1.8 * Math.cos(yaw), rootY - 1.8 * Math.sin(yaw))
      ctx.quadraticCurveTo(
        rootX + Math.sin(yaw) * reach * 0.65,
        rootY - Math.cos(yaw) * reach * 0.65,
        rootX + Math.sin(yaw + side * 0.14) * reach,
        rootY - Math.cos(yaw + side * 0.14) * reach,
      )
      ctx.lineTo(rootX + 1.8 * Math.cos(yaw), rootY + 1.8 * Math.sin(yaw))
      ctx.fill()
    }
  }

  for (let i = 0; i < 16; i++) {
    const t = 0.08 + i * 0.05
    const side = i % 2 === 0 ? -1 : 1
    spray(
      baseX,
      baseY - t * shootLength,
      side * (0.66 + rng() * 0.42),
      (145 - t * 92) * (0.85 + rng() * 0.2),
    )
  }
  spray(baseX, baseY, 0, shootLength)
  return canvas
}

export function leafTexture(kind: LeafKind): THREE.CanvasTexture {
  return assets.get(
    `model/tree/leafTex/${kind}`,
    () => {
      const tex = new THREE.CanvasTexture(
        kind === 'pine' ? paintPineCanvas() : paintLeafCanvas(kind),
      )
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      return tex
    },
    (tex) => tex.dispose(),
  )
}
