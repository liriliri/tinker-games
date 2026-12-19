/**
 * Tyre dimensions, the sidewall profile and the tyre maps.
 *
 * The tyre is lathed from a shared cross-section profile; v runs 0 at the inner bead, 0.5 at the crown, 1 at the OUTER bead (the mesh is mirrored per side, so v = 1 always faces outboard and the moulded lettering reads the right way round on both sides of the car).
 */

import { assets } from './assets'
import { clamp, lerp } from '../../../../lib/math'
import { hashSeed, makeRng } from '../../../../textures/share/noise'
import type { TyreMaps } from './wheelTypes'
import * as THREE from 'three'

const COMPOUND_COLOURS = {
  soft: '#e10600',
  medium: '#f5d000',
  hard: '#efefef',
  inter: '#2fbf3f',
  wet: '#1d6fe0',
} as const

export const TYRE_RADIUS = 0.36 // 720 mm outer diameter
export const TYRE_HALF_WIDTH_FRONT = 0.1525 // 305 section
export const TYRE_HALF_WIDTH_REAR = 0.2025 // 405 section
export const RIM_RADIUS = 0.2286 // 18 inch
/** Static contact-patch flattening at rest, metres. */
export const TYRE_SQUASH_STATIC = 0.0065
export const COMPOUNDS = ['soft', 'medium', 'hard', 'inter', 'wet'] as const

/** The five tyre compounds, and the one type they are all named by. */
export type TyreCompound = (typeof COMPOUNDS)[number]

export const WET_COMPOUNDS = new Set(['inter', 'wet'])

/** Residual disc temperature a carbon brake never drops below in a session. */
export const DISC_SOAK = 0.4

/**
 * `?brakes=0..1` pins a minimum disc temperature: staged captures reset the
 * cars, so their brakes are stone cold.
 */
export const BRAKE_FLOOR = (() => {
  if (typeof location === 'undefined') return 0
  const raw = new URLSearchParams(location.search).get('brakes')
  const v = parseFloat(raw ?? '')
  return Number.isFinite(v) ? clamp(v, 0, 1) : 0
})()

/** Pirelli marking colours are printed on black rubber, not lit paint — pull
 * them down so the band reads as a moulded stripe instead of a neon ring. */
export function bandColour(compound: string): THREE.Color {
  const ink =
    (COMPOUND_COLOURS as Record<string, string | undefined>)[compound] ??
    '#e10600'
  return new THREE.Color(ink).multiplyScalar(0.52)
}

// ---------------------------------------------------------------------------
// Cross-section profile
// ---------------------------------------------------------------------------

/**
 * Half the tyre cross-section, inner bead -> crown centre, as
 * `[radius, axialFractionOfSectionHalfWidth]`. Points are spaced roughly
 * evenly along the arc so the default LatheGeometry `v` (which is uniform in
 * INDEX, not arc length) is close to uniform in millimetres — that is what
 * lets one texture layout serve both the narrow front and the wide rear.
 */
export const HALF_PROFILE = [
  [0.2286, -0.93], // 0  bead seat on the rim flange
  [0.236, -0.968], // 1  sidewall flare
  [0.25, -0.995], // 2
  [0.268, -1.0], // 3  maximum section width
  [0.288, -0.994], // 4
  [0.306, -0.978], // 5
  [0.322, -0.95], // 6
  [0.336, -0.916], // 7  shoulder
  [0.347, -0.878], // 8
  [0.3545, -0.83], // 9
  [0.3585, -0.762], // 10 tread edge
  [0.3603, -0.64], // 11
  [0.3611, -0.43], // 12
  [0.3614, -0.18], // 13
  [0.3615, 0.0], // 14 crown centre
]

/** Full profile, inner bead (v=0) -> outer bead (v=1). */
function fullProfile() {
  const out = HALF_PROFILE.map(([r, a]) => [r, a])
  for (let i = HALF_PROFILE.length - 2; i >= 0; i--) {
    out.push([HALF_PROFILE[i][0], -HALF_PROFILE[i][1]])
  }
  return out
}
export const PROFILE = fullProfile()
const PROFILE_N = PROFILE.length // 29
const V_OF = (i: number): number => i / (PROFILE_N - 1)

// Landmarks in texture v, used by both the texture bake and the band ring.
export const V_TREAD_IN = V_OF(10) // 0.357 inner tread edge
export const V_TREAD_OUT = V_OF(18) // 0.643 outer tread edge
export const V_BAND_A = 0.82 // compound colour band, outer sidewall
export const V_BAND_B = 0.851
const V_BRAND = 0.782 // moulded brand wordmark, outboard of the band

/** Linearly interpolate the profile at a texture v. -> [r, aFrac] */
export function profileAtV(v: number): number[] {
  const f = clamp(v, 0, 1) * (PROFILE_N - 1)
  const i = Math.min(PROFILE_N - 2, Math.floor(f))
  const t = f - i
  return [
    lerp(PROFILE[i][0], PROFILE[i + 1][0], t),
    lerp(PROFILE[i][1], PROFILE[i + 1][1], t),
  ]
}

// ---------------------------------------------------------------------------
// Tyre textures — baked here rather than in textures/procedural.js because the
// layout is tied to this module's lathe profile.
// ---------------------------------------------------------------------------

export function canvas2d(
  w: number,
  h: number,
): { c: HTMLCanvasElement; x: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return {
    c,
    x: c.getContext('2d', {
      willReadFrequently: true,
    }) as CanvasRenderingContext2D,
  }
}

/**
 * The team's base coat, recovered from the livery canvas.
 *
 * `materials.js` does not publish the team colours: `paint` carries the livery
 * texture and a white base, and the only named colours on the bundle are the
 * accent (`caliper`) and the dark secondary (`paintSecondary`). The aero cover
 * has to be the PRIMARY, so take the modal colour of the livery canvas — every
 * painter lays the primary down as a full-canvas band before a single graphic
 * goes on top, which makes the most common quantised colour the base coat by
 * construction. Nearest-neighbour downsample: a resampling filter blends
 * neighbouring graphics into colours the car does not actually wear.
 */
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
    const { x } = canvas2d(N, M)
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

/** A small tileable grain tile, drawn repeatedly instead of per-pixel loops. */
function grainTile(seed: string, contrast: number): HTMLCanvasElement {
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
  x: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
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

/** Sobel a greyscale height canvas into a tangent-space normal map. */
function heightToNormal(
  hc: HTMLCanvasElement,
  strength: number,
): HTMLCanvasElement {
  const w = hc.width,
    h = hc.height
  const src = (
    hc.getContext('2d', {
      willReadFrequently: true,
    }) as CanvasRenderingContext2D
  ).getImageData(0, 0, w, h).data
  const { c, x } = canvas2d(w, h)
  const out = x.createImageData(w, h)
  const at = (px: number, py: number): number =>
    src[(((py + h) % h) * w + ((px + w) % w)) * 4]
  for (let y = 0; y < h; y++) {
    for (let px = 0; px < w; px++) {
      const dx = ((at(px + 1, y) - at(px - 1, y)) / 255) * strength
      const dy = ((at(px, y + 1) - at(px, y - 1)) / 255) * strength
      let nx = -dx,
        ny = -dy,
        nz = 1
      const inv = 1 / Math.hypot(nx, ny, nz)
      const o = (y * w + px) * 4
      out.data[o] = (nx * inv * 0.5 + 0.5) * 255
      out.data[o + 1] = (ny * inv * 0.5 + 0.5) * 255
      out.data[o + 2] = (nz * inv * 0.5 + 0.5) * 255
      out.data[o + 3] = 255
    }
  }
  x.putImageData(out, 0, 0)
  return c
}

function tyreTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.ClampToEdgeWrapping
  t.colorSpace = colorSpace
  t.anisotropy = 8
  return t
}

/**
 * Albedo + normal + ORM for one compound.
 *   u = around the circumference (1 wrap)
 *   v = across the profile, 0 inner bead .. 1 outer bead
 */
export function tyreMaps(compound: string): TyreMaps {
  return assets.get(`wheels/tyremaps/${compound}`, () => {
    const W = 2048,
      H = 1024
    const Y = (v: number): number => (1 - v) * H
    const wet = WET_COMPOUNDS.has(compound)
    const bandInk = '#' + bandColour(compound).getHexString()
    const rng = makeRng(hashSeed(`tyre/${compound}`))

    // --- albedo -----------------------------------------------------------
    const { c: al, x } = canvas2d(W, H)
    x.fillStyle = '#111114'
    x.fillRect(0, 0, W, H)

    // Sidewalls are a touch bluer and glossier than the scrubbed crown.
    const side = x.createLinearGradient(0, 0, 0, H)
    side.addColorStop(0.0, '#141519')
    side.addColorStop(1 - V_TREAD_OUT, '#0f1013')
    side.addColorStop(1 - V_TREAD_IN, '#0f1013')
    side.addColorStop(1.0, '#141519')
    x.fillStyle = side
    x.fillRect(0, 0, W, H)

    // Scrubbed tread band: rubber that has been worked is lighter and browner.
    const crown = x.createLinearGradient(0, Y(V_TREAD_OUT), 0, Y(V_TREAD_IN))
    crown.addColorStop(0.0, '#0b0b0c')
    crown.addColorStop(0.14, '#1b1a18')
    crown.addColorStop(0.5, '#211f1c')
    crown.addColorStop(0.86, '#1b1a18')
    crown.addColorStop(1.0, '#0b0b0c')
    x.fillStyle = crown
    x.fillRect(0, Y(V_TREAD_OUT), W, Y(V_TREAD_IN) - Y(V_TREAD_OUT))

    // Circumferential scrub streaks across the crown.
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

    // Compound colour band on both sidewalls (baked here, and repeated as real
    // geometry by buildBandGeometry so it catches a specular highlight).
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

    // Lettering. v = 1 is the OUTER bead, so the outer sidewall is drawn
    // upright and the inner one mirrored.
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

    // Wet compounds: dark grooves cut through the crown.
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

    // --- height -> normal --------------------------------------------------
    const { c: hc, x: hx } = canvas2d(W, H)
    hx.fillStyle = '#808080'
    hx.fillRect(0, 0, W, H)

    // Moulded circumferential ribs on the sidewalls.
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
    // Band edge is a moulded step.
    for (const [a, b] of [
      [V_BAND_A, V_BAND_B],
      [1 - V_BAND_B, 1 - V_BAND_A],
    ]) {
      hx.fillStyle = '#8c8c8c'
      hx.fillRect(0, Y(b), W, Y(a) - Y(b))
    }
    // Raised lettering.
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
    // MOULD FLASH. Where the two mould halves meet, a thin proud bead of rubber
    // is squeezed out. It runs round the tread edge on both shoulders — the most
    // recognisable relief on a new slick, the line that says it was moulded.
    for (const v of [V_TREAD_IN - 0.012, V_TREAD_OUT + 0.012]) {
      hx.strokeStyle = '#c8c8c8'
      hx.lineWidth = H * 0.0022
      hx.beginPath()
      for (let px = 0; px <= W; px += 6) {
        // A flash line wanders by a fraction of a millimetre; a perfectly
        // straight one reads as a decal.
        const y = Y(v) + Math.sin((px / W) * Math.PI * 2 * 3.5) * H * 0.0016
        px === 0 ? hx.moveTo(px, y) : hx.lineTo(px, y)
      }
      hx.stroke()
    }

    // VENT PIPS — the little spew nubs left by the mould's air vents, scattered
    // over the shoulders. Sub-millimetre, but they catch a specular each and
    // they are why a real sidewall is never a clean surface of revolution.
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

    // GRAINING across the crown: a worked slick tears in fine circumferential
    // ridges rather than wearing smooth.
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

    // THE PEBBLE, AND NOTHING MORE.
    //
    // A stronger normal does NOT read as more surface. The `contrast 1.0, alpha
    // 0.66` / Sobel `strength 5.0` pass did the opposite: full-amplitude white
    // noise sobels into a normal randomly tilted 50-60 degrees at EVERY texel,
    // mip and anisotropic filtering clump neighbouring texels into wormy,
    // coral-like ridges, and — the real cost — a randomised normal scatters the
    // specular lobe uniformly, so a low-roughness band and a high-roughness band
    // reflect identically and the three-zone roughness map underneath renders as
    // one material. The surface has to be a FINE EVEN PEBBLE for the roughness
    // split to be visible at all: normal for the millimetre grain, roughness for
    // the material.
    tileFill(hx, grainTile(`tyrebump/${compound}`, 0.52), W, H, 0.38, 1.0)

    // --- ORM ---------------------------------------------------------------
    //
    // THE TYRE'S ROUGHNESS IS THE TYRE. A slick has three distinct surfaces and
    // they are three distinct roughnesses — the live values are in the zone
    // table below:
    //
    //   crown     scrubbed by the road every lap and coated in its own melted
    //             rubber. It is GLOSSY, and the gloss is what makes a hot tyre
    //             read as hot.
    //   shoulder  never touches the road at racing camber, keeps the mould's
    //             blasted matte finish, collects marbles.
    //   sidewall  moulded rubber with a broad, low-frequency sheen — a real
    //             sidewall shows a soft vertical highlight travelling round it
    //             as the wheel turns.
    //
    // One value over the whole carcass gave the "uniform sandpaper-grain field"
    // finding: no scrub band, no mould flash, no sheen, no relief in the
    // lettering.
    //
    // Raised to 1024x512 because the moulded lettering now carries its own
    // roughness (moulded relief is glossier than the blasted field around it)
    // and 512x256 could not resolve a letter stroke.
    const OW = 1024,
      OH = 512
    const { c: oc, x: ox } = canvas2d(OW, OH)
    const OY = (v: number): number => (1 - v) * OH
    const orm = (ao: number, rough: number, metal = 0): string =>
      `rgb(${Math.round(clamp(ao, 0, 1) * 255)},${Math.round(clamp(rough, 0, 1) * 255)},${Math.round(clamp(metal, 0, 1) * 255)})`

    // THE THREE BANDS, written in v and mirrored about the crown. Zone edges are
    // pinned to the LATHE PROFILE:
    //
    //   v 0.357..0.643   crown / contact band   ROUGH 0.30 .. 0.44
    //   v 0.643..0.745   shoulder               ROUGH 0.92          (and mirror)
    //   v 0.745..0.955   sidewall               ROUGH 0.46 .. 0.60  (and mirror)
    //   v 0.955..1.000   bead                   ROUGH 0.68, AO down (and mirror)
    //
    // The step from the shoulder to the sidewall is deliberately HARD (0.015 of
    // v, about two texels): on the real tyre it is the edge of the moulded
    // sidewall panel, and a soft ramp there is what makes the whole flank read as
    // one continuous material.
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
      S(0.643, 1.0, 0.72), // tread edge; the crown gradient continues below
    ]
    const sheen = ox.createLinearGradient(0, 0, 0, OH)
    for (const [y, ink] of ZONES) sheen.addColorStop(clamp(y, 0, 1), ink)
    for (const [y, ink] of ZONES) sheen.addColorStop(clamp(1 - y, 0, 1), ink)
    ox.fillStyle = sheen
    ox.fillRect(0, 0, OW, OH)

    // THE SCRUBBED CROWN. A slick's contact band is polished by the road and
    // glazed with its own melted rubber every lap: it is the GLOSSIEST surface on
    // the car after the visor, and at 0.30 against the shoulder's 0.92 it is a
    // three-to-one roughness step — what it takes for the two to read as two
    // materials rather than one field with a gradient in it.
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

    // Scrub streaks: the crown is not uniformly polished. These follow the same
    // circumferential direction as the albedo streaks above, so a gloss run and
    // a colour run land together the way a real scrub mark does.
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

    // The moulded compound band: a paint-filled step, glossier than the rubber.
    for (const [a, b] of [
      [V_BAND_A, V_BAND_B],
      [1 - V_BAND_B, 1 - V_BAND_A],
    ]) {
      ox.fillStyle = orm(1, 0.3)
      ox.fillRect(0, OY(b), OW, OY(a) - OY(b))
    }

    // RELIEF LETTERING, in roughness as well as in the normal. A moulded
    // wordmark is formed against polished tool steel, so its faces come out
    // markedly glossier than the blasted field around them — most of what makes
    // sidewall lettering read at all under a low sun.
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

    // Bead shadow — the one place the tyre is genuinely occluded. AO only: the
    // bead's roughness is part of the zone ramp above, and re-flooding it here
    // (as a flat 0.74) clipped the outer 5 % of the sidewall sheen off.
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

    // Rubber pickup on both shoulders: marbles and melted rubber, matte and
    // blotchy — the reason a used tyre never reads as one material. Coarser and
    // weaker than round 5's: with the normal grain fine and even, this is the
    // only high-frequency term left on the roughness, and at 0.30 it speckled
    // the crown's gloss back off.
    tileFill(ox, grainTile(`tyreorm/${compound}`, 0.45), OW, OH, 0.17, 3.0)

    return {
      map: tyreTexture(al, THREE.SRGBColorSpace),
      // 5.0 -> 1.9: see the pebble note above. The relief that has to survive is
      // the LOW-frequency relief — the mould flash, the lettering, the band step
      // — and those are drawn as wide, high-contrast marks, so they lose far
      // less here than the per-texel grain does.
      normalMap: tyreTexture(heightToNormal(hc, 1.9), THREE.NoColorSpace),
      ormMap: tyreTexture(oc, THREE.NoColorSpace),
    }
  })
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------
