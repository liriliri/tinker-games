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
/**
 * A treeline — one card of *woodland mass*, not a tree. At 400 m a copse has no
 * branches and no trunks, just a lumpy dark silhouette with a lit crown.
 */
function create(o: TreeMassOptions = {}): THREE.CanvasTexture<Canvas2D> {
  const key = o.key ?? 'woodland'
  const dark = o.dark ?? [26, 34, 20]
  const litC = o.lit ?? [92, 104, 58]
  const solid = o.solid ?? 0.42
  const chew = o.chew ?? 190
  const blobs = o.blobs ?? 900
  const relief = o.relief ?? 1.0
  const form = o.form ?? 1.0
  const hue = o.hue ?? 0.0
  const gHot = 1 + 0.22 * form,
    gRim = 1 - 0.38 * form
  /**
   * `crown` scales the blob radius (the count falls as its square, so coverage is
   * unchanged). Crowns are ELLIPSES at a random aspect and tilt — a field of
   * identical circles reads as tiling.
   */
  const crown = o.crown ?? 1.0
  return paintCanvasTexture(
    512,
    256,
    (ctx: Ctx2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      const r = makeRng(hashSeed(key, 23))
      const COLS = 96
      const prof = new Float32Array(COLS + 1)
      for (let i = 0; i <= COLS; i++) {
        const u = i / COLS
        prof[i] =
          1.0 -
          relief *
            (0.5 -
              0.26 * Math.sin(u * 6.283 * 1.7 + 1.1) -
              0.16 * Math.sin(u * 6.283 * 4.3 + 2.7) -
              0.1 * Math.sin(u * 6.283 * 9.1 + 0.4))
      }
      const at = (x: number): number => {
        const f = (x / w) * COLS
        const i = Math.min(COLS - 1, Math.floor(f))
        return lerp(prof[i], prof[i + 1], f - i)
      }
      for (let x = 0; x < w; x++) {
        const top = h * (1 - at(x) * solid)
        ctx.fillStyle = `rgb(${(dark[0] * 0.72) | 0},${(dark[1] * 0.72) | 0},${(dark[2] * 0.72) | 0})`
        ctx.fillRect(x, top, 1, h - top)
      }
      const nBlobs = Math.max(24, Math.round(blobs / (crown * crown)))
      const tiers: [number, number, number, number][] = [
        [5, 0.26, 0.44, 0.86],
        [11, 0.09, 0.19, 1.02],
      ]
      for (let i = 0; i < nBlobs; i++) {
        const cx = r() * w
        const ceil = h * (1 - at(cx))
        const cy = ceil + Math.pow(r(), 0.7) * (h - ceil) * 1.05
        const rad = (5 + r() * 15) * crown
        const ecc = 0.62 + r() * 0.72
        const tilt = (r() - 0.5) * 0.9
        const t = clamp(1 - (cy - ceil) / Math.max(1, h - ceil), 0, 1)
        const j = 1 + (0.78 + r() * 0.44 - 1) * (0.45 + 0.55 * form)
        const hj = (r() - 0.5) * 2 * hue
        const cr = lerp(dark[0], litC[0], t * t) * j * (1 + hj * 0.55)
        const cg = lerp(dark[1], litC[1], t * t) * j * (1 - hj * 0.06)
        const cb = lerp(dark[2], litC[2], t * t) * j * (1 - hj * 0.62)
        const blob = (
          bx: number,
          by: number,
          br: number,
          be: number,
          bt: number,
          v: number,
        ): void => {
          const g = ctx.createRadialGradient(
            bx - br * 0.3,
            by - br * 0.34,
            br * 0.08,
            bx,
            by,
            br,
          )
          g.addColorStop(
            0,
            `rgb(${(cr * gHot * v) | 0},${(cg * gHot * v) | 0},${(cb * (1 + 0.18 * form) * v) | 0})`,
          )
          g.addColorStop(
            0.62,
            `rgb(${(cr * v) | 0},${(cg * v) | 0},${(cb * v) | 0})`,
          )
          g.addColorStop(
            1,
            `rgb(${(cr * gRim * v) | 0},${(cg * gRim * v) | 0},${(cb * (1 - 0.34 * form) * v) | 0})`,
          )
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.ellipse(bx, by, br, br * be, bt, 0, Math.PI * 2)
          ctx.fill()
        }
        blob(cx, cy, rad, ecc, tilt, 1)
        for (const [count, sMin, sMax, reach] of tiers) {
          const n2 = count + Math.floor(r() * count * 0.7)
          for (let k = 0; k < n2; k++) {
            const a = r() * Math.PI * 2
            const rr = Math.pow(r(), 0.5) * reach
            const bx = cx + Math.cos(a) * rad * rr
            const by = cy + Math.sin(a) * rad * ecc * rr
            const up = clamp(
              1 - (by - (cy - rad * ecc)) / (2 * rad * ecc),
              0,
              1,
            )
            const v = (0.74 + 0.46 * up * up) * (0.88 + r() * 0.26)
            blob(
              bx,
              by,
              rad * lerp(sMin, sMax, r()),
              0.6 + r() * 0.7,
              r() * 3.14,
              1 + (v - 1) * (0.35 + 0.65 * form),
            )
          }
        }
      }
      // with the crown, or a 60 px crown swallows a 6 px bite.
      ctx.globalCompositeOperation = 'destination-out'
      for (let i = 0; i < chew; i++) {
        const cx = r() * w
        const cs = 0.55 + 0.45 * crown
        const cy = h * (1 - at(cx)) - 2 + (r() - 0.5) * 14 * cs
        ctx.beginPath()
        ctx.ellipse(
          cx,
          cy,
          (3 + r() * 11) * cs,
          (3 + r() * 11) * cs * 0.8,
          r() * 3.14,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
      for (let x = 0; x < w; x++) {
        const e = Math.min(x, w - 1 - x) / (w * 0.16)
        if (e >= 1) continue
        const ragged =
          e * (0.8 + 0.34 * Math.sin(x * 0.37 + 1.7) * Math.sin(x * 0.11))
        ctx.globalAlpha = clamp(1.0 - ragged, 0, 1)
        ctx.fillRect(x, 0, 1, h)
        ctx.globalAlpha = 1
      }
      ctx.globalCompositeOperation = 'source-over'
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export const treeMass = defineTexture({ ...textures.treeMass, create })
export default textures.treeMass
