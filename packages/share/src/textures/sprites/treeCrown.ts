import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../share/noise'
import { paintCanvasTexture } from '../share/canvas'
import { clamp, lerp } from '../../lib/math'
/**
 * 2x2 atlas of broadleaf crowns. The old build stamped ~240 shaded `arc()`s
 * per cell, each with its own three-stop radial gradient — a gradient inside a
 * hard circular fill IS a rendered ball, so the crown read as bubble-wrap with
 * hard circular terminators. Three things make a canopy read:
 *
 *   1. ONE light direction for the WHOLE crown, not one per blob. Shading is a
 *      function of position in the crown only (`litAt`), so the mass has a
 *      single lit shoulder and a single shadowed underside. Per-mark variation
 *      is value jitter, never a gradient.
 *   2. A silhouette broken at LEAF-CLUSTER scale: the outer 40 % of the crown is
 *      ~4 500 small elongated leaf marks whose density falls to nothing at the
 *      envelope, so `alphaTest` carves a ragged, perforated edge.
 *   3. Structure INSIDE the mass: forking limbs and sky holes punched through
 *      the crown. A canopy with no holes in it is a shrub.
 *
 * The envelope itself is a 3-octave angular wobble on an ellipse.
 */
function create() {
  return paintCanvasTexture(
    1024,
    1024,
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      const r = makeRng(hashSeed('crowns', 41))
      const C = w / 2
      const base: number[] = [34, 43, 32],
        tip: number[] = [104, 116, 77]
      for (let cell = 0; cell < 4; cell++) {
        const ox = (cell % 2) * C,
          oy = ((cell >> 1) & 1) * C
        const rx = C * (0.4 + 0.06 * (cell % 2))
        const ry = C * (0.36 + 0.08 * ((cell >> 1) & 1))
        const cx = ox + C * 0.5,
          cy = oy + C * 0.52
        const p0 = r() * 6.2832,
          p1 = r() * 6.2832,
          p2 = r() * 6.2832
        const env = (a: number): number =>
          1 +
          0.19 * Math.sin(3 * a + p0) +
          0.12 * Math.sin(5 * a + p1) +
          0.07 * Math.sin(9 * a + p2)
        ctx.save()
        ctx.beginPath()
        ctx.rect(ox, oy, C, C)
        ctx.clip()

        const litAt = (x: number, y: number): number => {
          const nx = (x - cx) / rx,
            ny = (y - cy) / ry
          const dir = clamp(0.52 - ny * 0.62 - nx * 0.2, 0, 1)
          const core = 1 - 0.26 * clamp(1.15 - Math.hypot(nx, ny), 0, 1)
          return clamp(dir * core, 0, 1)
        }
        const inkAt = (x: number, y: number, j: number): string => {
          const t = Math.pow(litAt(x, y), 1.35) * j
          return `rgb(${lerp(base[0], tip[0], t) | 0},${lerp(base[1], tip[1], t) | 0},${lerp(base[2], tip[2], t) | 0})`
        }

        // --- limbs -------------------------------------------------------------
        ctx.lineCap = 'round'
        ctx.strokeStyle = 'rgb(46,37,29)'
        const limb = (
          x: number,
          y: number,
          ang: number,
          len: number,
          wid: number,
          depth: number,
        ): void => {
          const ex = x + Math.cos(ang) * len,
            ey = y + Math.sin(ang) * len
          ctx.lineWidth = wid
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.quadraticCurveTo(
            x + Math.cos(ang - 0.2) * len * 0.6,
            y + Math.sin(ang - 0.2) * len * 0.6,
            ex,
            ey,
          )
          ctx.stroke()
          if (depth <= 0) return
          for (let k = 0; k < 2; k++) {
            limb(
              ex,
              ey,
              ang + (k ? 0.55 : -0.5) + (r() - 0.5) * 0.4,
              len * (0.52 + r() * 0.18),
              Math.max(1, wid * 0.55),
              depth - 1,
            )
          }
        }
        const bx0 = cx + (r() - 0.5) * rx * 0.18
        for (let i = 0; i < 3; i++) {
          limb(
            bx0,
            cy + ry * 0.92,
            -Math.PI / 2 + (i - 1) * 0.42 + (r() - 0.5) * 0.2,
            ry * (0.62 + r() * 0.22),
            C * 0.02,
            2,
          )
        }

        /**
         * FOLIAGE. Clusters of small elongated marks, never a filled disc. Density
         * falls to zero at the envelope, making the alpha-tested outline ragged.
         */
        const mark = (x: number, y: number, j: number, alpha: number): void => {
          ctx.globalAlpha = alpha
          ctx.fillStyle = inkAt(x, y, j)
          ctx.beginPath()
          ctx.ellipse(
            x,
            y,
            C * (0.01 + r() * 0.014),
            C * (0.005 + r() * 0.008),
            r() * Math.PI,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
        // mass thins into the sky instead of ending at a line.
        for (let i = 0; i < 190; i++) {
          const a = r() * Math.PI * 2
          const rad = Math.pow(r(), 0.52)
          const e = env(a)
          const gx = cx + Math.cos(a) * rx * rad * e
          const gy = cy + Math.sin(a) * ry * rad * e
          const spread = C * (0.045 + r() * 0.055) * lerp(1.0, 1.5, rad)
          const n = Math.round(lerp(34, 14, rad))
          const j = 0.82 + r() * 0.36
          for (let k = 0; k < n; k++) {
            const ma = r() * Math.PI * 2
            const mr = Math.pow(r(), 0.6) * spread
            mark(
              gx + Math.cos(ma) * mr,
              gy + Math.sin(ma) * mr,
              j,
              rad > 0.82 ? 0.55 + r() * 0.45 : 1.0,
            )
          }
        }
        ctx.globalAlpha = 1

        // --- sky holes and bitten outline ---
        ctx.globalCompositeOperation = 'destination-out'
        ctx.fillStyle = '#000'
        for (let i = 0; i < 10; i++) {
          const a = r() * Math.PI * 2
          const rad = Math.pow(r(), 0.7) * 0.72
          const hx = cx + Math.cos(a) * rx * rad,
            hy = cy + Math.sin(a) * ry * rad
          for (let k = 0; k < 4; k++) {
            ctx.beginPath()
            ctx.ellipse(
              hx + (r() - 0.5) * C * 0.05,
              hy + (r() - 0.5) * C * 0.05,
              C * (0.01 + r() * 0.016),
              C * (0.007 + r() * 0.012),
              r() * Math.PI,
              0,
              Math.PI * 2,
            )
            ctx.fill()
          }
        }
        for (let i = 0; i < 150; i++) {
          const a = r() * Math.PI * 2
          const e = env(a)
          const rad = 0.8 + r() * 0.3
          ctx.beginPath()
          ctx.ellipse(
            cx + Math.cos(a) * rx * rad * e,
            cy + Math.sin(a) * ry * rad * e,
            C * (0.014 + r() * 0.03),
            C * (0.01 + r() * 0.022),
            r() * Math.PI,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
        ctx.globalCompositeOperation = 'source-over'
        ctx.restore()
        // Erode the cell border so neighbouring cells never bleed at low mips.
        ctx.save()
        ctx.globalCompositeOperation = 'destination-out'
        ctx.fillStyle = '#000'
        const m = C * 0.035
        ctx.fillRect(ox, oy, C, m)
        ctx.fillRect(ox, oy + C - m, C, m)
        ctx.fillRect(ox, oy, m, C)
        ctx.fillRect(ox + C - m, oy, m, C)
        ctx.restore()
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export const treeCrown = defineTexture({ ...textures.treeCrown, create })
export default textures.treeCrown
