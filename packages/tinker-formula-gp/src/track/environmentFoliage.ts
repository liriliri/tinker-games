/**
 * Procedural canvas textures for grass blades, tree canopies and the crown atlas.
 */
import * as THREE from 'three'
import { makeRng, hashSeed } from 'tinker-share/models/vehicles/formula1'
import { clamp, lerp } from 'tinker-share/lib/math'
import type {
  AerialPerspectiveOptions,
  TreeMassOptions,
} from './environmentCommon'
import { canvasTexture } from './environmentTextures'
export function bladeCardTexture(
  key: string,
  dry: number,
): THREE.CanvasTexture {
  return canvasTexture(
    key,
    1024,
    256,
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      const r = makeRng(hashSeed(key, 17))
      const blades = 150
      const order: number[] = []
      for (let i = 0; i < blades; i++) order.push(r())
      order.sort()
      for (let i = 0; i < blades; i++) {
        const depth = i / (blades - 1) // back to front
        // Absolute pixel metrics: the atlas is windowed, so size lean and width against the WINDOW (~174 px), not the sheet.
        const x0 = w * (0.02 + r() * 0.96)
        const lean = (r() - 0.5) * 96
        const len = h * (0.3 + Math.pow(r(), 0.7) * 0.66)
        const wide = 2.4 + r() * 3.6
        const v = (0.3 + r() * 0.3) * (0.55 + depth * 0.55)
        const d = clamp(dry + (r() - 0.5) * 0.35, 0, 1)
        const cr = Math.round(255 * v * lerp(0.62, 1.02, d))
        const cg = Math.round(255 * v * lerp(1.0, 0.96, d))
        const cb = Math.round(255 * v * lerp(0.34, 0.56, d))
        const tipX = x0 + lean,
          tipY = h - len
        const midX = x0 + lean * 0.3,
          midY = h - len * 0.58
        const grad = ctx.createLinearGradient(x0, h, tipX, tipY)
        grad.addColorStop(
          0,
          `rgb(${Math.round(cr * 0.45)},${Math.round(cg * 0.45)},${Math.round(cb * 0.45)})`,
        )
        grad.addColorStop(0.45, `rgb(${cr},${cg},${cb})`)
        grad.addColorStop(
          1,
          `rgb(${Math.min(255, Math.round(cr * 1.25))},${Math.min(255, Math.round(cg * 1.18))},${Math.round(cb * 1.1)})`,
        )
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.moveTo(x0 - wide, h)
        ctx.quadraticCurveTo(midX - wide * 0.55, midY, tipX, tipY)
        ctx.quadraticCurveTo(midX + wide * 0.55, midY, x0 + wide, h)
        ctx.closePath()
        ctx.fill()
      }
      ctx.globalAlpha = 0.55
      for (let i = 0; i < 104; i++) {
        const bx = w * r(),
          by = h - h * 0.05 * r()
        ctx.fillStyle = `rgb(${70 + Math.floor(r() * 40)},${70 + Math.floor(r() * 45)},${36 + Math.floor(r() * 24)})`
        ctx.fillRect(bx, by, 2 + r() * 5, 1 + r() * 2)
      }
      ctx.globalAlpha = 1
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

/**
 * AERIAL PERSPECTIVE — the one function that owns distance haze on vegetation.
 *
 * `scene.fog` is tuned so an 8 km skyline reads correctly; at 1 km it delivers
 * 13 % haze, right for the *terrain* but badly wrong for a woodland CARD,
 * which carries baked-in crown-to-shadow contrast that a real canopy does not
 * deliver through a kilometre of air. In `wide` the 1 km treeline came back
 * MORE saturated and LESS blue than the 200 m trees in front of it: depth
 * ordering inverted.
 *
 * So every vegetation material gets one extra haze term — the SAME term with the
 * SAME constant for near, mid and far bands. Monotone in view depth by
 * construction, and `max()` against the scene fog guarantees it can never haze
 * LESS than the ground the trees stand on.
 *
 * Ladder at K = 6.0e-4, ceiling 0.46 (haze fraction):
 *   200 m 0.01 | 500 m 0.07 | 800 m 0.16 | 1.25 km 0.34 | 2 km 0.61 | 3 km 0.77
 * against scene fog at 0.004 / 0.02 / 0.06 / 0.13 / 0.30 / 0.55 and the city
 * band at 8 km on 1.00. Desaturation runs on the same curve, because scattered
 * light is what removes chroma.
 *
 * IT RIDES ON TOP OF `sky.js`'s CHUNK, IT DOES NOT REPLACE IT: the composite is
 * 1-(1-skyHaze)(1-vegHaze), still monotone in depth. sky.js's `fog_pars_fragment`
 * declares `vFogWorldPos` and NOT `vFogDepth`, so distance is reconstructed the
 * way the chunk itself does it.
 *
 * The haze COLOUR is the sky's own zenith/horizon probe — the same pair
 * `apexScatter` is built from — so vegetation fades into exactly the sky behind
 * it. Guarded by USE_FOG so `?fog=0` compiles it out.
 */
export const AP_K = 6.0e-4
export function aerialPerspective<T extends THREE.Material>(
  mat: T,
  { k = AP_K, max = 0.46, desat = 0.42, key }: AerialPerspectiveOptions,
): T {
  const prev = mat.onBeforeCompile
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      `
#include <fog_fragment>
#ifdef USE_FOG
  {
    vec3 apRay = vFogWorldPos - cameraPosition;
    float apD = max( length( apRay ), 1e-4 );
    float apT = apD * ${k.toExponential(4)};
    float ap = ( 1.0 - exp( - apT * apT ) ) * ${max.toFixed(4)};
    float apUp = clamp( ( apRay.y / apD ) * 1.8 + 0.12, 0.0, 1.0 );
    vec3 apHaze = mix( apexAerialHorizon, apexAerialZenith, apUp );
    float apL = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( apL ), ap * ${desat.toFixed(4)} );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, apHaze, ap );
  }
#endif
`,
    )
  }
  mat.customProgramCacheKey = () => `apex-ap-${key}`
  return mat
}

/**
 * A treeline — one card of *woodland mass*, not a tree.
 *
 * At 400 m a copse has no branches and no trunks: it is a lumpy dark silhouette
 * with a lit crown, a shadowed underside and a ragged top edge, and that is
 * exactly what a distant landscape is made of. Drawing that directly (instead
 * of instancing ten thousand tree cards and letting them mip into mush) is what
 * lets the hills carry forest cover for 700 triangles.
 */
export function treeMassTexture(
  key: string,
  o: TreeMassOptions = {},
): THREE.CanvasTexture {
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
   * `crown` — CROWN SIZE IS THE WHOLE DEFECT, AND IT WAS OFF BY FIVE TIMES.
   *
   * The blob radius was a hard-coded 5-15 px whatever the card was. The mid
   * card is 78 m wide and typically 600 m away, so it lands at ~1 texel per   * pixel and those blobs rendered as 10-30 px circles. A real crown is ~8 m
   * across, 36 screen pixels at 600 m. The blobs were a third to a tenth of
   * the angular size of the thing they depict — where the eye reads
   * "aggregate", not "canopy". The problem is the SCALE, not the shading.
   *
   * `crown` multiplies the radius, and the blob count comes down as its square
   * so the coverage is unchanged. Crowns are ELLIPSES at a random aspect and
   * tilt, not circles, because a field of identical circles reads as tiling.
   */
  const crown = o.crown ?? 1.0
  return canvasTexture(
    key,
    512,
    256,
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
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
export function crownAtlas() {
  return canvasTexture(
    'env/crowns',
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
