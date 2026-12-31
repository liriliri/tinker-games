import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../../lib/textures/noise'
import {
  paintCanvasTexture,
  type Canvas2D,
  type Ctx2D,
} from '../../lib/textures/canvas'
import { clamp, lerp } from '../../lib/math'

export interface TreeMassOptions {
  key?: string
  size?: number
  dark?: number[]
  lit?: number[]
  solid?: number
  chew?: number
  blobs?: number
  relief?: number
  form?: number
  hue?: number
  crown?: number
}

function rgb(r: number, g: number, b: number, a = 1): string {
  const rr = clamp(Math.round(r), 0, 255)
  const gg = clamp(Math.round(g), 0, 255)
  const bb = clamp(Math.round(b), 0, 255)
  return a >= 1 ? `rgb(${rr},${gg},${bb})` : `rgba(${rr},${gg},${bb},${a})`
}

/** Paint a single pointed/lanceolate leaf blade at `(x, y)` with rotation `ang`. */
function drawLeaf(
  ctx: Ctx2D,
  x: number,
  y: number,
  len: number,
  wid: number,
  ang: number,
): void {
  const ca = Math.cos(ang)
  const sa = Math.sin(ang)
  const tx = x + ca * len
  const ty = y + sa * len
  const mx = x + ca * len * 0.45
  const my = y + sa * len * 0.45
  const nx = -sa * wid
  const ny = ca * wid
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.quadraticCurveTo(mx + nx, my + ny, tx, ty)
  ctx.quadraticCurveTo(mx - nx, my - ny, x, y)
  ctx.fill()
}

/** Paint a radiating tuft of pointed leaves around `(cx, cy)` to replace smooth bubble gradients. */
function drawLeafTuft(
  ctx: Ctx2D,
  rng: () => number,
  cx: number,
  cy: number,
  radius: number,
  count: number,
  baseR: number,
  baseG: number,
  baseB: number,
  spread: number,
): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.75
    const dist = Math.pow(rng(), 0.72) * radius * 0.62
    const lx = cx + Math.cos(a) * dist
    const ly = cy + Math.sin(a) * dist * 0.85
    const len = radius * (0.48 + rng() * 0.52)
    const wid = len * (0.28 + rng() * 0.16)
    const shade = 1 + (rng() - 0.5) * spread
    // Upper leaves catch slightly more light than lower leaves in the same tuft.
    const lift = clamp(0.5 - Math.sin(a) * 0.5, 0, 1) * 0.16
    const k = shade + lift - 0.06
    ctx.fillStyle = rgb(baseR * k, baseG * k, baseB * (k * 0.98))
    drawLeaf(ctx, lx, ly, len, wid, a + (rng() - 0.5) * 0.5)
  }
}

/**
 * Procedural treeline / shrub / hedgerow foliage card built from overlapping
 * pointed-leaf tufts, subtle interior twigs, and a grounded base AO rather
 * than smooth radial-gradient ellipses on a solid rectangle.
 */
function create(o: TreeMassOptions = {}): THREE.CanvasTexture<Canvas2D> {
  const key = o.key ?? 'woodland'
  const dark = o.dark ?? [26, 34, 20]
  const litC = o.lit ?? [92, 104, 58]
  const solid = o.solid ?? 0.52
  const chew = o.chew ?? 160
  const blobs = o.blobs ?? 900
  const relief = o.relief ?? 0.9
  const form = o.form ?? 1.0
  const hue = o.hue ?? 0.12
  const crown = o.crown ?? 1.0

  return paintCanvasTexture(
    512,
    256,
    (ctx: Ctx2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      const r = makeRng(hashSeed(key, 29))

      // Overlapping rounded crown domes form an organic skyline profile.
      const COLS = 128
      const prof = new Float32Array(COLS + 1)
      const domeCount = Math.max(4, Math.round(7 / Math.max(0.75, crown * 0.72)))
      const domes: Array<{ c: number; hw: number; peak: number }> = []
      for (let d = 0; d < domeCount; d++) {
        const c = (d + 0.25 + r() * 0.5) / domeCount
        const hw = (0.1 + r() * 0.12) * Math.min(1.4, crown * 0.88 + 0.2)
        const peak = 1 - relief * (0.08 + r() * 0.36)
        domes.push({ c, hw, peak })
      }
      for (let i = 0; i <= COLS; i++) {
        const u = i / COLS
        let best = 0.22
        for (const dm of domes) {
          const t = Math.abs(u - dm.c) / dm.hw
          if (t < 1) {
            const bell = Math.sqrt(Math.max(0, 1 - t * t))
            best = Math.max(best, dm.peak * (0.35 + 0.65 * bell))
          }
        }
        const ripple =
          0.06 * Math.sin(u * Math.PI * 2 * 5.3 + 0.9) +
          0.04 * Math.sin(u * Math.PI * 2 * 11.7 + 2.2)
        prof[i] = clamp(best + ripple * relief, 0.14, 0.96)
      }
      const at = (x: number): number => {
        const f = clamp((x / w) * COLS, 0, COLS - 0.001)
        const i = Math.floor(f)
        return lerp(prof[i], prof[i + 1], f - i)
      }

      // 1. Dark irregular interior core strictly inside the lower crown silhouette.
      const coreScale = clamp(solid * 0.78, 0.28, 0.76)
      ctx.fillStyle = rgb(dark[0] * 0.62, dark[1] * 0.65, dark[2] * 0.62)
      ctx.beginPath()
      ctx.moveTo(0, h)
      for (let x = 0; x <= w; x += 2) {
        const top = h * (1 - at(x) * coreScale)
        const jitter = (Math.sin(x * 0.21) + Math.cos(x * 0.47)) * 2.5
        ctx.lineTo(x, top + jitter)
      }
      ctx.lineTo(w, h)
      ctx.closePath()
      ctx.fill()

      // 2. Subtle dark woody branch/twig hints in the lower 35% of the mass.
      const twigCount = Math.round(28 + (1 - coreScale) * 24)
      ctx.lineCap = 'round'
      for (let i = 0; i < twigCount; i++) {
        const bx = w * (0.06 + r() * 0.88)
        const by = h - r() * h * 0.1
        const len = h * (0.14 + r() * 0.22) * at(bx)
        const ang = -Math.PI / 2 + (r() - 0.5) * 0.55
        const mx = bx + Math.cos(ang) * len * 0.55
        const my = by + Math.sin(ang) * len * 0.55
        const tx = bx + Math.cos(ang + (r() - 0.5) * 0.35) * len
        const ty = by + Math.sin(ang + (r() - 0.5) * 0.35) * len
        ctx.strokeStyle = rgb(
          dark[0] * 0.82 + 12,
          dark[1] * 0.74 + 8,
          dark[2] * 0.62 + 5,
        )
        ctx.lineWidth = 1.6 + r() * 2.0
        ctx.beginPath()
        ctx.moveTo(bx, by)
        ctx.quadraticCurveTo(mx, my, tx, ty)
        ctx.stroke()
      }

      // 3. Hierarchical leaf tufts: shadow base -> mid body -> sunlit crown -> highlight flecks.
      const densityScale = clamp(blobs / 900, 0.55, 1.8)
      const invCrown = 1 / Math.max(0.75, crown * 0.82)
      const layers: Array<{
        count: number
        yMin: number
        yMax: number
        rMin: number
        rMax: number
        leaves: number
        litBias: number
        spread: number
        valMul: number
      }> = [
        // Deep interior shadow tufts
        {
          count: Math.round(145 * densityScale * invCrown),
          yMin: 0.18,
          yMax: 1.02,
          rMin: 11,
          rMax: 22,
          leaves: 9,
          litBias: 0.08,
          spread: 0.26,
          valMul: 0.78,
        },
        // Mid-tone body & protruding silhouette tufts
        {
          count: Math.round(210 * densityScale * invCrown),
          yMin: 0.0,
          yMax: 0.96,
          rMin: 8,
          rMax: 17,
          leaves: 10,
          litBias: 0.44,
          spread: 0.34,
          valMul: 0.96,
        },
        // Sun-lit upper crown clusters
        {
          count: Math.round(145 * densityScale * invCrown),
          yMin: -0.02,
          yMax: 0.62,
          rMin: 6,
          rMax: 13,
          leaves: 9,
          litBias: 0.82,
          spread: 0.32,
          valMul: 1.08,
        },
        // Crisp small top highlight sprigs
        {
          count: Math.round(80 * densityScale * invCrown),
          yMin: -0.03,
          yMax: 0.34,
          rMin: 4,
          rMax: 9,
          leaves: 6,
          litBias: 0.96,
          spread: 0.24,
          valMul: 1.18,
        },
      ]

      for (const layer of layers) {
        for (let i = 0; i < layer.count; i++) {
          const cx = w * (0.04 + r() * 0.92)
          const ceil = h * (1 - at(cx))
          const span = Math.max(12, h - ceil)
          const ry = lerp(layer.yMin, layer.yMax, Math.pow(r(), 0.82))
          const cy = clamp(ceil + ry * span, 6, h + 4)
          const heightLit = clamp(1 - (cy - ceil) / span, 0, 1)
          const t = clamp(
            lerp(heightLit * heightLit, layer.litBias, 0.55) +
              (r() - 0.5) * 0.22 * form,
            0,
            1,
          )
          const hj = (r() - 0.5) * 2 * hue
          const cr =
            lerp(dark[0], litC[0], t) * layer.valMul * (1 + hj * 0.42)
          const cg =
            lerp(dark[1], litC[1], t) * layer.valMul * (1 - hj * 0.04)
          const cb =
            lerp(dark[2], litC[2], t) * layer.valMul * (1 - hj * 0.5)
          const rad = lerp(layer.rMin, layer.rMax, r()) * (0.72 + crown * 0.32)
          drawLeafTuft(
            ctx,
            r,
            cx,
            cy,
            rad,
            layer.leaves,
            cr,
            cg,
            cb,
            layer.spread,
          )
        }
      }

      // 4. Carve subtle sky pinholes between upper crown tufts (never big sponge bites).
      ctx.globalCompositeOperation = 'destination-out'
      const pinholes = Math.round(chew * 0.55)
      for (let i = 0; i < pinholes; i++) {
        const cx = r() * w
        const ceil = h * (1 - at(cx))
        const cy = ceil + r() * Math.min(h * 0.34, (h - ceil) * 0.48)
        drawLeaf(
          ctx,
          cx,
          cy,
          3 + r() * 6,
          1.4 + r() * 2.8,
          r() * Math.PI * 2,
        )
      }

      // Feathered leafy side taper so cards never show hard vertical edges.
      for (let x = 0; x < w; x++) {
        const e = Math.min(x, w - 1 - x) / (w * 0.14)
        if (e >= 1) continue
        const ragged =
          e * (0.78 + 0.36 * Math.sin(x * 0.33 + 1.4) * Math.sin(x * 0.13))
        if (ragged < 0.48) {
          ctx.globalAlpha = clamp((0.48 - ragged) / 0.48, 0, 1)
          ctx.fillRect(x, 0, 1, h)
        }
      }
      ctx.globalAlpha = 1

      // 5. Grounding AO at the base so foliage seats cleanly into turf.
      ctx.globalCompositeOperation = 'source-atop'
      const ao = ctx.createLinearGradient(0, h * 0.62, 0, h)
      ao.addColorStop(0, 'rgba(0,0,0,0)')
      ao.addColorStop(1, 'rgba(10,14,8,0.42)')
      ctx.fillStyle = ao
      ctx.fillRect(0, h * 0.62, w, h * 0.38)
      ctx.globalCompositeOperation = 'source-over'
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export const treeMass = defineTexture({ ...textures.treeMass, create })
export default textures.treeMass
