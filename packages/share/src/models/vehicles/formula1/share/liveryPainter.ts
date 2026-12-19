/**
 * The canvas painter: panels, text, patches and gradients.
 *
 * v is a fraction of the SECTION PERIMETER, which runs from ~0.2 m at the nose to ~1.9 m at the sidepods, so a band of constant dv is nine times wider mid-car than at the tail.
 */

import type { Canvas2D, Ctx2D } from '../../../../textures/share/canvas'
import { lerp } from '../../../../lib/math'
import { BODY_LENGTH, circumferenceAt } from './liveryConstants'
import * as THREE from 'three'

/** Grab a 2-D context from either canvas flavour; throws if the browser refuses. */
export function ctx2d(canvas: Canvas2D, willReadFrequently = false): Ctx2D {
  const options: CanvasRenderingContext2DSettings = { willReadFrequently }
  const ctx =
    typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas
      ? canvas.getContext('2d', options)
      : (canvas as HTMLCanvasElement).getContext('2d', options)
  if (!ctx) throw new Error('livery: 2D canvas context unavailable')
  return ctx
}

export function dataTex(
  bytes: Uint8Array,
  w: number,
  h: number,
  colorSpace: THREE.ColorSpace,
): THREE.DataTexture {
  const t = new THREE.DataTexture(
    bytes,
    w,
    h,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  )
  t.colorSpace = colorSpace
  t.wrapS = THREE.ClampToEdgeWrapping
  t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 16
  t.flipY = false // authored in body-UV space, same as the livery canvas
  t.needsUpdate = true
  return t
}

/** Unit-height gaussian falloff; `d` is a signed distance, `s` the half width. */
export const gauss = (d: number, s: number): number =>
  Math.exp(-(d / s) * (d / s))

/** Bilinear lookup into a small float grid — cheap large-scale noise. */
export function gridSample(
  grid: Float32Array,
  gw: number,
  gh: number,
  u: number,
  v: number,
): number {
  const x = u * gw - 0.5,
    y = v * gh - 0.5
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const fx = x - x0,
    fy = y - y0
  const wrap = (a: number, n: number): number => ((a % n) + n) % n
  const i00 = wrap(y0, gh) * gw + wrap(x0, gw)
  const i10 = wrap(y0, gh) * gw + wrap(x0 + 1, gw)
  const i01 = wrap(y0 + 1, gh) * gw + wrap(x0, gw)
  const i11 = wrap(y0 + 1, gh) * gw + wrap(x0 + 1, gw)
  return lerp(
    lerp(grid[i00], grid[i10], fx),
    lerp(grid[i01], grid[i11], fx),
    fy,
  )
}

export type Point2 = readonly [number, number]
type Stop = readonly [number, string]

interface TextOptions {
  face?: 'right' | 'left' | 'top'
  metres?: number
  colour?: string
  weight?: number
  spacing?: number
  align?: CanvasTextAlign
  italic?: boolean
  alpha?: number
  maxMetres?: number
}

interface PatchOptions {
  bg?: string
  fg?: string
  face?: 'right' | 'left' | 'top'
  weight?: number
}

/** The (u, v) drawing surface returned by `makePainter`. */
export interface Painter {
  ctx: Ctx2D
  W: number
  H: number
  X: (u: number) => number
  Y: (v: number) => number
  band(
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    fill: string | CanvasGradient,
  ): void
  poly(pts: readonly Point2[], fill: string): void
  mirrorPoly(pts: readonly Point2[], fill: string): void
  gradientBand(
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    stops: readonly Stop[],
  ): void
  gradientV(
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    stops: readonly Stop[],
  ): void
  text(u: number, v: number, str: string, o?: TextOptions): void
  flankText(u: number, dv: number, str: string, o?: TextOptions): void
  patch(
    u: number,
    v: number,
    wM: number,
    hM: number,
    label: string,
    o?: PatchOptions,
  ): void
  flankPatch(
    u: number,
    dv: number,
    wM: number,
    hM: number,
    label: string,
    o?: PatchOptions,
  ): void
}

/**
 * Wraps a 2D context with body-UV drawing primitives. Every draw is emitted
 * three times (v, v-1, v+1) so shapes straddling the right-flank seam at
 * v = 0 appear on both halves of the canvas.
 */
export function makePainter(ctx: Ctx2D, W: number, H: number): Painter {
  const X = (u: number): number => u * W
  const Y = (v: number): number => v * H
  // Derived from the PASSED width, not from LIVERY_W: the bake runs the painter
  // at 2x into an offscreen canvas and downsamples, so every metres-to-pixels
  // conversion has to follow the canvas it is actually drawing on. A module-level
  // constant silently halves `squash` under supersampling.
  const pxPerMU = W / BODY_LENGTH

  const wrapped = (fn: () => void): void => {
    for (const dy of [0, -H, H]) {
      ctx.save()
      ctx.translate(0, dy)
      fn()
      ctx.restore()
    }
  }

  const path = (pts: readonly Point2[]): void => {
    ctx.beginPath()
    pts.forEach(([u, v], i) =>
      i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)),
    )
    ctx.closePath()
  }

  return {
    ctx,
    W,
    H,
    X,
    Y,
    /** Axis-aligned band in (u, v). */
    band(u0, u1, v0, v1, fill) {
      ctx.fillStyle = fill
      wrapped(() => ctx.fillRect(X(u0), Y(v0), X(u1) - X(u0), Y(v1) - Y(v0)))
    },
    /** Polygon in (u, v). */
    poly(pts, fill) {
      ctx.fillStyle = fill
      wrapped(() => {
        path(pts)
        ctx.fill()
      })
    },
    /** Polygon plus its mirror image about the top centreline (v = 0.25). */
    mirrorPoly(pts, fill) {
      this.poly(pts, fill)
      this.poly(
        pts.map(([u, v]): Point2 => [u, 0.5 - v]),
        fill,
      )
    },
    /** Soft longitudinal gradient band — used for shading, never for hard edges. */
    gradientBand(u0, u1, v0, v1, stops) {
      const g = ctx.createLinearGradient(X(u0), 0, X(u1), 0)
      for (const [t, c] of stops) g.addColorStop(t, c)
      this.band(u0, u1, v0, v1, g)
    },
    /** Vertical (circumferential) gradient — the shoulder-to-underside falloff. */
    gradientV(u0, u1, v0, v1, stops) {
      const g = ctx.createLinearGradient(0, Y(v0), 0, Y(v1))
      for (const [t, c] of stops) g.addColorStop(t, c)
      this.band(u0, u1, Math.min(v0, v1), Math.max(v0, v1), g)
    },
    /**
     * Text on the body. `face` picks the orientation fix-up: 'right' rotated
     * 180 deg (see the header — u AND v are both flipped there), 'left' as
     * drawn, 'top' rotated -90 deg. `metres` is the CAP HEIGHT in real metres.
     *
     * `maxMetres` is the width budget ALONG THE SURFACE. Pass it for anything
     * whose length depends on data, so the cap height shrinks to fit instead of
     * running off the end of its block — a wordmark that overflows its white
     * patch is what reads as garbled or clipped lettering.
     */
    text(u, v, str, o = {}) {
      const {
        face = 'left',
        metres = 0.1,
        colour = '#ffffff',
        weight = 800,
        spacing = 0,
        align = 'center',
        italic = false,
        alpha = 1,
        maxMetres = 0,
      } = o
      const pxV = H / circumferenceAt(u)
      let size = face === 'top' ? metres * pxPerMU : metres * pxV
      const squash = face === 'top' ? pxV / pxPerMU : pxPerMU / pxV
      const font = (s: number): string =>
        `${italic ? 'italic ' : ''}${weight} ${s.toFixed(1)}px "Helvetica Neue", Helvetica, Arial, sans-serif`
      ctx.save()
      ctx.letterSpacing = `${(spacing * size).toFixed(1)}px`
      ctx.font = font(size)
      if (maxMetres > 0) {
        // Drawn extent runs along u for the flanks and along v on the top deck;
        // after `scale(squash, 1)` a measured px width lands as measure * squash / (px per metre in the drawn direction).
        const perM = face === 'top' ? pxV : pxPerMU
        const drawnM = (ctx.measureText(str).width * squash) / perM
        if (drawnM > maxMetres) {
          size *= maxMetres / drawnM
          ctx.letterSpacing = `${(spacing * size).toFixed(1)}px`
          ctx.font = font(size)
        }
      }
      ctx.globalAlpha = alpha
      ctx.textAlign = align
      ctx.textBaseline = 'middle'
      ctx.fillStyle = colour
      wrapped(() => {
        ctx.translate(X(u), Y(v))
        // 'right' needs BOTH flips (u reversed by the viewpoint, v reversed by
        // the ring winding) — that is a 180 deg rotation, not a mirror.
        if (face === 'right') ctx.scale(-1, -1)
        else if (face === 'top') ctx.rotate(-Math.PI / 2)
        ctx.scale(squash, 1)
        ctx.fillText(str, 0, 0)
      })
      ctx.restore()
    },
    /** Symmetric pair of flank marks (right mirrored, left as drawn). */
    flankText(u, dv, str, o = {}) {
      this.text(u, 0.25 - dv, str, { ...o, face: 'right' })
      this.text(u, 0.25 + dv, str, { ...o, face: 'left' })
    },
    /** Sponsor patch: a rounded block with a wordmark, sized in metres. */
    patch(u, v, wM, hM, label, o = {}) {
      const { bg = '#f2f4f7', fg = '#101216', face = 'left', weight = 800 } = o
      const pxV = H / circumferenceAt(u)
      const dv = (hM * pxV) / H / 2
      const du = (wM * pxPerMU) / W / 2
      const r = Math.min(du, dv) * 0.28
      ctx.save()
      ctx.fillStyle = bg
      wrapped(() => {
        ctx.beginPath()
        ctx.roundRect(X(u - du), Y(v - dv), X(2 * du), Y(2 * dv), [X(r), Y(r)])
        ctx.fill()
      })
      ctx.restore()
      this.text(u, v, label, {
        face,
        metres: hM * 0.46,
        colour: fg,
        weight,
        spacing: 0.04,
        maxMetres: wM * 0.86,
      })
    },
    /** Same patch on both flanks. */
    flankPatch(u, dv, wM, hM, label, o = {}) {
      this.patch(u, 0.25 - dv, wM, hM, label, { ...o, face: 'right' })
      this.patch(u, 0.25 + dv, wM, hM, label, { ...o, face: 'left' })
    },
  }
}
