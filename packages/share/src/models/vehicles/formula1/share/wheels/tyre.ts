import {
  canvas2d,
  canvasNormalMap,
  type Canvas2D,
  type Ctx2D,
} from '../../../../../textures/share/canvas'
import { assets } from '../assets'
import { clamp, lerp } from '../../../../../lib/math'
import { hashSeed, makeRng } from '../../../../../textures/share/noise'
import type { TyreMaps } from './types'
import * as THREE from 'three'

const COMPOUND_COLOURS = {
  soft: '#e10600',
  medium: '#f5d000',
  hard: '#efefef',
  inter: '#2fbf3f',
  wet: '#1d6fe0',
} as const

export const TYRE_RADIUS = 0.36
export const TYRE_HALF_WIDTH_FRONT = 0.1525
export const TYRE_HALF_WIDTH_REAR = 0.2025
export const RIM_RADIUS = 0.2286
export const TYRE_SQUASH_STATIC = 0.0065
export const COMPOUNDS = ['soft', 'medium', 'hard', 'inter', 'wet'] as const

export type TyreCompound = (typeof COMPOUNDS)[number]

export const WET_COMPOUNDS = new Set(['inter', 'wet'])

export const DISC_SOAK = 0.4

export const BRAKE_FLOOR = (() => {
  if (typeof location === 'undefined') return 0
  const raw = new URLSearchParams(location.search).get('brakes')
  const v = parseFloat(raw ?? '')
  return Number.isFinite(v) ? clamp(v, 0, 1) : 0
})()

export function bandColour(compound: string): THREE.Color {
  const ink =
    (COMPOUND_COLOURS as Record<string, string | undefined>)[compound] ??
    '#e10600'
  return new THREE.Color(ink).multiplyScalar(0.52)
}

// Radius in metres and lateral offset as a fraction of half-width, from bead to crown.
export const HALF_PROFILE = [
  [0.2286, -0.93], // 0  bead seat on the rim flange
  [0.236, -0.968],
  [0.25, -0.995],
  [0.268, -1.0], // 3  maximum section width
  [0.288, -0.994],
  [0.306, -0.978],
  [0.322, -0.95],
  [0.336, -0.916], // 7  shoulder
  [0.347, -0.878],
  [0.3545, -0.83],
  [0.3585, -0.762], // 10 tread edge
  [0.3603, -0.64],
  [0.3611, -0.43],
  [0.3614, -0.18],
  [0.3615, 0.0], // 14 crown centre
]

function fullProfile() {
  const out = HALF_PROFILE.map(([r, a]) => [r, a])
  for (let i = HALF_PROFILE.length - 2; i >= 0; i--) {
    out.push([HALF_PROFILE[i][0], -HALF_PROFILE[i][1]])
  }
  return out
}
export const PROFILE = fullProfile()
const PROFILE_N = PROFILE.length
const V_OF = (i: number): number => i / (PROFILE_N - 1)

export const V_TREAD_IN = V_OF(10) // 0.357 inner tread edge
export const V_TREAD_OUT = V_OF(18) // 0.643 outer tread edge
export const V_BAND_A = 0.82
export const V_BAND_B = 0.851
const V_BRAND = 0.782

export function profileAtV(v: number): number[] {
  const f = clamp(v, 0, 1) * (PROFILE_N - 1)
  const i = Math.min(PROFILE_N - 2, Math.floor(f))
  const t = f - i
  return [
    lerp(PROFILE[i][0], PROFILE[i + 1][0], t),
    lerp(PROFILE[i][1], PROFILE[i + 1][1], t),
  ]
}

// The paint material is white under the texture. Estimate the base coat from its most common colour.
export function liveryBaseColour(
  paintMaterial?: THREE.MeshPhysicalMaterial | null,
): THREE.Color {
  const fallback = () => new THREE.Color(0x2a2c33)
  const img = paintMaterial?.map?.image as unknown as
    { width?: number } | undefined
  if (!img || !img.width) return fallback()
  try {
    const N = 256,
      M = 128
    const { x } = canvas2d(N, M, true)
    x.imageSmoothingEnabled = false
    x.drawImage(img as unknown as CanvasImageSource, 0, 0, N, M)
    const d = x.getImageData(0, 0, N, M).data
    const bins = new Map<number, number[]>()
    let best: number[] | null = null
    for (let i = 0; i < d.length; i += 4) {
      const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)
      let b = bins.get(key)
      if (!b) bins.set(key, (b = [0, 0, 0, 0]))
      b[0] += d[i]
      b[1] += d[i + 1]
      b[2] += d[i + 2]
      b[3]++
      if (!best || b[3] > best[3]) best = b
    }
    if (!best) return fallback()
    return new THREE.Color().setRGB(
      best[0] / best[3] / 255,
      best[1] / best[3] / 255,
      best[2] / best[3] / 255,
      THREE.SRGBColorSpace,
    )
  } catch {
    return fallback()
  }
}

function grainTile(seed: string, contrast: number): Canvas2D {
  const N = 256
  const { c, x } = canvas2d(N, N)
  const img = x.createImageData(N, N)
  const rng = makeRng(hashSeed(seed))
  for (let i = 0; i < N * N; i++) {
    const v = 128 + (rng() - 0.5) * 255 * contrast
    img.data[i * 4] =
      img.data[i * 4 + 1] =
      img.data[i * 4 + 2] =
        clamp(v, 0, 255)
    img.data[i * 4 + 3] = 255
  }
  x.putImageData(img, 0, 0)
  return c
}

function tileFill(
  x: Ctx2D,
  tile: Canvas2D,
  w: number,
  h: number,
  alpha: number,
  scale: number,
): void {
  x.save()
  x.globalAlpha = alpha
  x.globalCompositeOperation = 'overlay'
  const s = tile.width * scale
  for (let py = 0; py < h; py += s)
    for (let px = 0; px < w; px += s) x.drawImage(tile, px, py, s, s)
  x.restore()
}

function tyreTexture(
  canvas: Canvas2D,
  colorSpace: THREE.ColorSpace,
): THREE.CanvasTexture<Canvas2D> {
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.ClampToEdgeWrapping
  t.colorSpace = colorSpace
  t.anisotropy = 8
  return t
}

export function tyreMaps(compound: string): TyreMaps {
  return assets.maps(`wheels/tyremaps/${compound}`, () => {
    const W = 2048,
      H = 1024
    const Y = (v: number): number => (1 - v) * H
    const wet = WET_COMPOUNDS.has(compound)
    const bandInk = '#' + bandColour(compound).getHexString()
    const rng = makeRng(hashSeed(`tyre/${compound}`))

    const { c: al, x } = canvas2d(W, H)
    x.fillStyle = '#111114'
    x.fillRect(0, 0, W, H)

    const side = x.createLinearGradient(0, 0, 0, H)
    side.addColorStop(0.0, '#141519')
    side.addColorStop(1 - V_TREAD_OUT, '#0f1013')
    side.addColorStop(1 - V_TREAD_IN, '#0f1013')
    side.addColorStop(1.0, '#141519')
    x.fillStyle = side
    x.fillRect(0, 0, W, H)

    const crown = x.createLinearGradient(0, Y(V_TREAD_OUT), 0, Y(V_TREAD_IN))
    crown.addColorStop(0.0, '#0b0b0c')
    crown.addColorStop(0.14, '#1b1a18')
    crown.addColorStop(0.5, '#211f1c')
    crown.addColorStop(0.86, '#1b1a18')
    crown.addColorStop(1.0, '#0b0b0c')
    x.fillStyle = crown
    x.fillRect(0, Y(V_TREAD_OUT), W, Y(V_TREAD_IN) - Y(V_TREAD_OUT))

    for (let i = 0; i < 420; i++) {
      const v = V_TREAD_IN + rng() * (V_TREAD_OUT - V_TREAD_IN)
      const x0 = rng() * W,
        len = 60 + rng() * 420
      x.globalAlpha = 0.05 + rng() * 0.09
      x.strokeStyle = rng() > 0.4 ? '#4a463c' : '#0a0a0b'
      x.lineWidth = 1 + rng() * 3
      x.beginPath()
      x.moveTo(x0, Y(v))
      x.lineTo(x0 + len, Y(v) + (rng() - 0.5) * 6)
      x.stroke()
    }
    x.globalAlpha = 1

    for (const [a, b, flip] of [
      [V_BAND_A, V_BAND_B, 1],
      [1 - V_BAND_B, 1 - V_BAND_A, -1],
    ]) {
      const g = x.createLinearGradient(0, Y(b), 0, Y(a))
      g.addColorStop(0, '#00000000')
      x.fillStyle = bandInk
      x.fillRect(0, Y(b), W, Y(a) - Y(b))
      void g
      void flip
    }

    const REPEATS = 4
    for (let i = 0; i < REPEATS; i++) {
      const cx = (i + 0.35) * (W / REPEATS)
      for (const [vBrand, vBand, flip] of [
        [V_BRAND, (V_BAND_A + V_BAND_B) / 2, 1],
        [1 - V_BRAND, 1 - (V_BAND_A + V_BAND_B) / 2, -1],
      ]) {
        x.save()
        x.translate(cx, Y(vBrand))
        x.scale(1, flip)
        x.textAlign = 'center'
        x.textBaseline = 'middle'
        x.fillStyle = '#c2c2c2'
        x.letterSpacing = `${Math.round(W * 0.006)}px`
        x.font = `900 ${Math.round(H * 0.038)}px Helvetica, Arial, sans-serif`
        x.fillText('APEX', 0, 0)
        x.restore()

        x.save()
        x.translate(cx + W / (REPEATS * 2), Y(vBand))
        x.scale(1, flip)
        x.textAlign = 'center'
        x.textBaseline = 'middle'
        x.fillStyle = compound === 'hard' ? '#101010' : '#f2f2f2'
        x.letterSpacing = `${Math.round(W * 0.003)}px`
        x.font = `800 ${Math.round(H * 0.022)}px Helvetica, Arial, sans-serif`
        x.fillText(`${compound.toUpperCase()}`, 0, 0)
        x.restore()
      }
    }

    if (wet) {
      x.strokeStyle = '#050506'
      x.lineWidth = H * (compound === 'wet' ? 0.026 : 0.017)
      x.lineCap = 'round'
      const lanes = compound === 'wet' ? 4 : 3
      for (let i = 0; i < lanes; i++) {
        const v = V_TREAD_IN + ((i + 0.5) / lanes) * (V_TREAD_OUT - V_TREAD_IN)
        x.beginPath()
        for (let px = 0; px <= W; px += 8) {
          const y = Y(v) + Math.sin((px / W) * Math.PI * 2 * 9) * H * 0.018
          px === 0 ? x.moveTo(px, y) : x.lineTo(px, y)
        }
        x.stroke()
      }
    }

    tileFill(x, grainTile(`tyregrain/${compound}`, 0.6), W, H, 0.31, 1.0)

    const { c: hc, x: hx } = canvas2d(W, H, true)
    hx.fillStyle = '#808080'
    hx.fillRect(0, 0, W, H)

    for (let i = 0; i < 26; i++) {
      const v = 0.66 + (i / 26) * 0.33
      for (const vv of [v, 1 - v]) {
        hx.strokeStyle = i % 2 ? '#8e8e8e' : '#727272'
        hx.lineWidth = H * 0.0035
        hx.beginPath()
        hx.moveTo(0, Y(vv))
        hx.lineTo(W, Y(vv))
        hx.stroke()
      }
    }
    for (const [a, b] of [
      [V_BAND_A, V_BAND_B],
      [1 - V_BAND_B, 1 - V_BAND_A],
    ]) {
      hx.fillStyle = '#8c8c8c'
      hx.fillRect(0, Y(b), W, Y(a) - Y(b))
    }
    for (let i = 0; i < REPEATS; i++) {
      const cx = (i + 0.35) * (W / REPEATS)
      for (const [vBrand, vBand, flip] of [
        [V_BRAND, (V_BAND_A + V_BAND_B) / 2, 1],
        [1 - V_BRAND, 1 - (V_BAND_A + V_BAND_B) / 2, -1],
      ]) {
        hx.save()
        hx.translate(cx, Y(vBrand))
        hx.scale(1, flip)
        hx.textAlign = 'center'
        hx.textBaseline = 'middle'
        hx.fillStyle = '#e2e2e2'
        hx.letterSpacing = `${Math.round(W * 0.006)}px`
        hx.font = `900 ${Math.round(H * 0.038)}px Helvetica, Arial, sans-serif`
        hx.fillText('APEX', 0, 0)
        hx.restore()
        hx.save()
        hx.translate(cx + W / (REPEATS * 2), Y(vBand))
        hx.scale(1, flip)
        hx.textAlign = 'center'
        hx.textBaseline = 'middle'
        hx.fillStyle = '#d0d0d0'
        hx.letterSpacing = `${Math.round(W * 0.003)}px`
        hx.font = `800 ${Math.round(H * 0.022)}px Helvetica, Arial, sans-serif`
        hx.fillText(`${compound.toUpperCase()}`, 0, 0)
        hx.restore()
      }
    }
    if (wet) {
      hx.strokeStyle = '#2a2a2a'
      hx.lineWidth = H * (compound === 'wet' ? 0.026 : 0.017)
      hx.lineCap = 'round'
      const lanes = compound === 'wet' ? 4 : 3
      for (let i = 0; i < lanes; i++) {
        const v = V_TREAD_IN + ((i + 0.5) / lanes) * (V_TREAD_OUT - V_TREAD_IN)
        hx.beginPath()
        for (let px = 0; px <= W; px += 8) {
          const y = Y(v) + Math.sin((px / W) * Math.PI * 2 * 9) * H * 0.018
          px === 0 ? hx.moveTo(px, y) : hx.lineTo(px, y)
        }
        hx.stroke()
      }
    }
    for (const v of [V_TREAD_IN - 0.012, V_TREAD_OUT + 0.012]) {
      hx.strokeStyle = '#c8c8c8'
      hx.lineWidth = H * 0.0022
      hx.beginPath()
      for (let px = 0; px <= W; px += 6) {
        const y = Y(v) + Math.sin((px / W) * Math.PI * 2 * 3.5) * H * 0.0016
        px === 0 ? hx.moveTo(px, y) : hx.lineTo(px, y)
      }
      hx.stroke()
    }

    for (let i = 0; i < 260; i++) {
      const side = rng() > 0.5
      const v = side ? 0.7 + rng() * 0.2 : 0.1 + rng() * 0.2
      const px = rng() * W
      const r = H * (0.0022 + rng() * 0.0026)
      const g = hx.createRadialGradient(px, Y(v), 0, px, Y(v), r)
      g.addColorStop(0, '#d6d6d6')
      g.addColorStop(1, '#80808000')
      hx.fillStyle = g
      hx.beginPath()
      hx.arc(px, Y(v), r, 0, Math.PI * 2)
      hx.fill()
    }

    for (let i = 0; i < 340; i++) {
      const v = V_TREAD_IN + rng() * (V_TREAD_OUT - V_TREAD_IN)
      const x0 = rng() * W,
        len = 30 + rng() * 200
      hx.globalAlpha = 0.12 + rng() * 0.16
      hx.strokeStyle = rng() > 0.5 ? '#9a9a9a' : '#666666'
      hx.lineWidth = 1 + rng() * 2.5
      hx.beginPath()
      hx.moveTo(x0, Y(v))
      hx.lineTo(x0 + len, Y(v) + (rng() - 0.5) * 4)
      hx.stroke()
    }
    hx.globalAlpha = 1

    tileFill(hx, grainTile(`tyrebump/${compound}`, 0.52), W, H, 0.38, 1.0)

    const OW = 1024,
      OH = 512
    const { c: oc, x: ox } = canvas2d(OW, OH)
    const OY = (v: number): number => (1 - v) * OH
    const orm = (ao: number, rough: number, metal = 0): string =>
      `rgb(${Math.round(clamp(ao, 0, 1) * 255)},${Math.round(clamp(rough, 0, 1) * 255)},${Math.round(clamp(metal, 0, 1) * 255)})`

    const S = (v: number, ao: number, rough: number): [number, string] => [
      1 - v,
      orm(ao, rough),
    ]
    const ZONES: [number, string][] = [
      S(1.0, 0.62, 0.68), // outer bead, in the flange's shadow
      S(0.958, 0.86, 0.6),
      S(0.945, 1.0, 0.54),
      S(0.9, 1.0, 0.46), // sidewall sheen crest — the soft vertical highlight
      S(0.86, 1.0, 0.55),
      S(0.82, 1.0, 0.47), // second crest, on the compound-band step
      S(0.775, 1.0, 0.58),
      S(0.76, 1.0, 0.6),
      S(0.745, 1.0, 0.92), // <- hard step into the matte shoulder
      S(0.66, 1.0, 0.92),
      S(0.643, 1.0, 0.72),
    ]
    const sheen = ox.createLinearGradient(0, 0, 0, OH)
    for (const [y, ink] of ZONES) sheen.addColorStop(clamp(y, 0, 1), ink)
    for (const [y, ink] of ZONES) sheen.addColorStop(clamp(1 - y, 0, 1), ink)
    ox.fillStyle = sheen
    ox.fillRect(0, 0, OW, OH)

    const rg = ox.createLinearGradient(0, OY(V_TREAD_OUT), 0, OY(V_TREAD_IN))
    rg.addColorStop(0.0, orm(1, 0.72))
    rg.addColorStop(0.09, orm(1, 0.44))
    rg.addColorStop(0.28, orm(1, 0.33))
    rg.addColorStop(0.5, orm(1, 0.3))
    rg.addColorStop(0.72, orm(1, 0.33))
    rg.addColorStop(0.91, orm(1, 0.44))
    rg.addColorStop(1.0, orm(1, 0.72))
    ox.fillStyle = rg
    ox.fillRect(0, OY(V_TREAD_OUT), OW, OY(V_TREAD_IN) - OY(V_TREAD_OUT))

    ox.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 260; i++) {
      const v = V_TREAD_IN + rng() * (V_TREAD_OUT - V_TREAD_IN)
      const x0 = rng() * OW,
        len = 40 + rng() * 260
      ox.globalAlpha = 0.1 + rng() * 0.16
      ox.strokeStyle = orm(1, rng() > 0.45 ? 0.34 : 0.62)
      ox.lineWidth = 1 + rng() * 4
      ox.beginPath()
      ox.moveTo(x0, OY(v))
      ox.lineTo(x0 + len, OY(v) + (rng() - 0.5) * 5)
      ox.stroke()
    }
    ox.globalAlpha = 1

    for (const [a, b] of [
      [V_BAND_A, V_BAND_B],
      [1 - V_BAND_B, 1 - V_BAND_A],
    ]) {
      ox.fillStyle = orm(1, 0.3)
      ox.fillRect(0, OY(b), OW, OY(a) - OY(b))
    }

    for (let i = 0; i < REPEATS; i++) {
      const cx = (i + 0.35) * (OW / REPEATS)
      for (const [vBrand, vBand, flip] of [
        [V_BRAND, (V_BAND_A + V_BAND_B) / 2, 1],
        [1 - V_BRAND, 1 - (V_BAND_A + V_BAND_B) / 2, -1],
      ]) {
        ox.save()
        ox.translate(cx, OY(vBrand))
        ox.scale(1, flip)
        ox.textAlign = 'center'
        ox.textBaseline = 'middle'
        ox.fillStyle = orm(1, 0.24)
        ox.letterSpacing = `${Math.round(OW * 0.006)}px`
        ox.font = `900 ${Math.round(OH * 0.038)}px Helvetica, Arial, sans-serif`
        ox.fillText('APEX', 0, 0)
        ox.restore()
        ox.save()
        ox.translate(cx + OW / (REPEATS * 2), OY(vBand))
        ox.scale(1, flip)
        ox.textAlign = 'center'
        ox.textBaseline = 'middle'
        ox.fillStyle = orm(1, 0.22)
        ox.letterSpacing = `${Math.round(OW * 0.003)}px`
        ox.font = `800 ${Math.round(OH * 0.022)}px Helvetica, Arial, sans-serif`
        ox.fillText(`${compound.toUpperCase()}`, 0, 0)
        ox.restore()
      }
    }

    for (const [a, b] of [
      [0.0, 0.048],
      [0.952, 1.0],
    ]) {
      ox.save()
      ox.globalCompositeOperation = 'multiply'
      ox.fillStyle = 'rgb(150,255,255)'
      ox.fillRect(0, OY(b), OW, OY(a) - OY(b))
      ox.restore()
    }

    tileFill(ox, grainTile(`tyreorm/${compound}`, 0.45), OW, OH, 0.17, 3.0)

    return {
      map: tyreTexture(al, THREE.SRGBColorSpace),
      normalMap: tyreTexture(canvasNormalMap(hc, 1.9), THREE.NoColorSpace),
      ormMap: tyreTexture(oc, THREE.NoColorSpace),
    }
  })
}
