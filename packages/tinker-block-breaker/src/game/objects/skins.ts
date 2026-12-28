import Phaser from 'phaser'
import clamp from 'licia/clamp'
import min from 'licia/min'
import { BRICK_H, BRICK_W, PADDLE_H } from '../constants'
import { getRenderScale } from '../../lib/scale'
import { shade, toCss } from '../../lib/util'

/**
 * Room around a skin for its shadow, so the shadow is never clipped. The
 * padding is the same on every side, which keeps a skin centred on the
 * object it stands for.
 */
const PAD = 4

const BRICK_RADIUS = 3
/** Width of the four facets that frame the face of a brick. */
const BRICK_BEVEL = 4

export interface BrickSkin {
  /** How hard the facets catch the light; steel and gold take more. */
  shine: number
  /** Faint brushed lines, which make a brick read as metal. */
  brushed?: boolean
  /** Overall opacity, for bricks that are not quite there. */
  alpha?: number
}

function rgba(color: number, alpha: number): string {
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = clamp(radius, 0, min(w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fillPolygon(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
): void {
  ctx.beginPath()
  ctx.moveTo(points[0][0], points[0][1])
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i][0], points[i][1])
  }
  ctx.closePath()
  ctx.fill()
}

/**
 * Paints a skin into a canvas texture at the current render scale. Canvas
 * gradients and shadows are far smoother than anything Graphics can stack,
 * and a texture costs one draw per object however detailed it is.
 */
function paintTexture(
  scene: Phaser.Scene,
  key: string,
  designWidth: number,
  designHeight: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
  pad = PAD,
): boolean {
  if (scene.textures.exists(key)) return true

  const scale = getRenderScale()
  const texture = scene.textures.createCanvas(
    key,
    Math.max(1, Math.ceil((designWidth + pad * 2) * scale)),
    Math.max(1, Math.ceil((designHeight + pad * 2) * scale)),
  )
  if (!texture) return false

  const ctx = texture.getContext()
  ctx.setTransform(scale, 0, 0, scale, pad * scale, pad * scale)
  paint(ctx)
  texture.refresh()
  return true
}

/**
 * A brick as a cut glass tile: a body that runs from light to dark, four
 * facets lit from the top left, and a face split by a diagonal so it reads
 * as a gem rather than as a flat button.
 */
function paintBrick(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  base: number,
  skin: BrickSkin,
): void {
  const scale = getRenderScale()
  const shine = skin.shine
  const b = BRICK_BEVEL
  const faceW = w - b * 2
  const faceH = h - b * 2

  // The shadow is cast by the first fill only; canvas shadows ignore the
  // transform, so blur and offset are given in real pixels.
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
  ctx.shadowBlur = 3 * scale
  ctx.shadowOffsetY = 1.5 * scale
  roundRectPath(ctx, 0, 0, w, h, BRICK_RADIUS)
  ctx.fillStyle = toCss(shade(base, -0.45))
  ctx.fill()
  ctx.restore()

  if (skin.alpha !== undefined) ctx.globalAlpha = skin.alpha

  const body = ctx.createLinearGradient(0, 0, 0, h)
  body.addColorStop(0, toCss(shade(base, 0.26)))
  body.addColorStop(0.5, toCss(base))
  body.addColorStop(1, toCss(shade(base, -0.34)))
  roundRectPath(ctx, 0, 0, w, h, BRICK_RADIUS)
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  roundRectPath(ctx, 0, 0, w, h, BRICK_RADIUS)
  ctx.clip()

  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.4 * shine)})`
  fillPolygon(ctx, [
    [0, 0],
    [w, 0],
    [w - b, b],
    [b, b],
  ])
  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.18 * shine)})`
  fillPolygon(ctx, [
    [0, 0],
    [b, b],
    [b, h - b],
    [0, h],
  ])
  ctx.fillStyle = 'rgba(0, 0, 0, 0.26)'
  fillPolygon(ctx, [
    [w, 0],
    [w, h],
    [w - b, h - b],
    [w - b, b],
  ])
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
  fillPolygon(ctx, [
    [0, h],
    [w, h],
    [w - b, h - b],
    [b, h - b],
  ])

  const face = ctx.createLinearGradient(0, b, 0, h - b)
  face.addColorStop(0, toCss(shade(base, 0.12)))
  face.addColorStop(1, toCss(shade(base, -0.16)))
  ctx.fillStyle = face
  ctx.fillRect(b, b, faceW, faceH)

  // The face is cut from corner to corner, so the upper left half is the
  // one that faces the light and the tile reads as a cut gem.
  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.16 * shine)})`
  fillPolygon(ctx, [
    [b, b],
    [w - b, b],
    [b, h - b],
  ])
  ctx.fillStyle = 'rgba(0, 0, 0, 0.12)'
  fillPolygon(ctx, [
    [w - b, b],
    [w - b, h - b],
    [b, h - b],
  ])

  if (skin.brushed) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.fillRect(b, b + faceH * 0.3, faceW, 0.6)
    ctx.fillRect(b, b + faceH * 0.66, faceW, 0.6)
  }

  // A bright lip along the top of the face and a glint beside it.
  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.5 * shine)})`
  ctx.fillRect(b + 1, b, faceW - 2, 0.8)
  ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, 0.75 * shine)})`
  roundRectPath(ctx, b + 1.5, b + 1.5, 4, 1.3, 0.65)
  ctx.fill()

  ctx.restore()

  // A dark rim keeps the tile crisp against its neighbours.
  roundRectPath(ctx, 0.5, 0.5, w - 1, h - 1, BRICK_RADIUS)
  ctx.lineWidth = 1
  ctx.strokeStyle = rgba(shade(base, -0.62), 0.9)
  ctx.stroke()
}

/**
 * The paddle as a polished capsule: a rounded metal cap at each end, a
 * brighter core running through the middle and a hard highlight along the
 * top, so it looks like a bar of glass and steel rather than a flat strip.
 */
function paintPaddle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  base: number,
): void {
  const scale = getRenderScale()
  const r = h / 2

  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
  ctx.shadowBlur = 4 * scale
  ctx.shadowOffsetY = 2 * scale
  roundRectPath(ctx, 0, 0, w, h, r)
  ctx.fillStyle = toCss(shade(base, -0.5))
  ctx.fill()
  ctx.restore()

  const body = ctx.createLinearGradient(0, 0, 0, h)
  body.addColorStop(0, toCss(shade(base, 0.42)))
  body.addColorStop(0.45, toCss(base))
  body.addColorStop(1, toCss(shade(base, -0.42)))
  roundRectPath(ctx, 0, 0, w, h, r)
  ctx.fillStyle = body
  ctx.fill()

  ctx.save()
  roundRectPath(ctx, 0, 0, w, h, r)
  ctx.clip()

  const core = ctx.createLinearGradient(0, h * 0.3, 0, h * 0.72)
  core.addColorStop(0, toCss(shade(base, 0.32)))
  core.addColorStop(1, toCss(shade(base, -0.08)))
  roundRectPath(ctx, h * 0.55, h * 0.3, w - h * 1.1, h * 0.42, h * 0.21)
  ctx.fillStyle = core
  ctx.fill()

  for (const cx of [r, w - r]) {
    const cap = ctx.createRadialGradient(
      cx - r * 0.3,
      r - r * 0.35,
      r * 0.1,
      cx,
      r,
      r,
    )
    cap.addColorStop(0, toCss(shade(base, 0.5)))
    cap.addColorStop(0.55, toCss(shade(base, 0.08)))
    cap.addColorStop(1, toCss(shade(base, -0.26)))
    ctx.beginPath()
    ctx.arc(cx, r, r, 0, Math.PI * 2)
    ctx.fillStyle = cap
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)'
    ctx.stroke()
  }

  // Machined joints along the bar, the way the classic paddle was segmented.
  for (let x = h * 1.5; x < w - h * 1.4; x += h * 1.1) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)'
    ctx.fillRect(x, 0, 0.9, h)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.fillRect(x + 0.9, 0, 0.6, h)
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)'
  roundRectPath(ctx, h * 0.72, h * 0.15, w - h * 1.44, h * 0.13, h * 0.065)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'
  ctx.fillRect(h * 0.6, h * 0.82, w - h * 1.2, 0.8)

  ctx.restore()

  roundRectPath(ctx, 0.5, 0.5, w - 1, h - 1, r - 0.5)
  ctx.lineWidth = 1
  ctx.strokeStyle = rgba(shade(base, -0.66), 0.95)
  ctx.stroke()
}

/** Room around the frame for its glow, wider than a brick skin needs. */
const FRAME_PAD = 16
/** How far the corner blocks stand proud of the rails. */
const FRAME_CAP = 3
/** Distance between the machined joints along a rail. */
const FRAME_JOINT = 46
/** How far the shadow of a wall reaches into the field. */
const FRAME_SHADOW = 18

/**
 * The walls of the field as one piece: a machined rail with a block on each
 * corner, a neon line along the inside and a soft shadow falling into the
 * field, so the play area reads as a tray rather than as three rectangles.
 */
function paintFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  metal: number,
  neon: number,
): void {
  const scale = getRenderScale()

  // The first fill carries the halo; the rail is painted over it after.
  ctx.save()
  ctx.shadowColor = rgba(neon, 0.5)
  ctx.shadowBlur = 9 * scale
  ctx.fillStyle = toCss(shade(metal, -0.5))
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(w, 0)
  ctx.lineTo(w, h)
  ctx.lineTo(w - t, h)
  ctx.lineTo(w - t, t)
  ctx.lineTo(t, t)
  ctx.lineTo(t, h)
  ctx.lineTo(0, h)
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  // Each rail runs from light to dark across its thickness, lit from the
  // top left, so the frame looks raised.
  const top = ctx.createLinearGradient(0, 0, 0, t)
  top.addColorStop(0, toCss(shade(metal, 0.38)))
  top.addColorStop(0.5, toCss(metal))
  top.addColorStop(1, toCss(shade(metal, -0.4)))
  ctx.fillStyle = top
  ctx.fillRect(0, 0, w, t)

  const left = ctx.createLinearGradient(0, 0, t, 0)
  left.addColorStop(0, toCss(shade(metal, 0.32)))
  left.addColorStop(0.5, toCss(metal))
  left.addColorStop(1, toCss(shade(metal, -0.42)))
  ctx.fillStyle = left
  ctx.fillRect(0, t, t, h - t)

  const right = ctx.createLinearGradient(w - t, 0, w, 0)
  right.addColorStop(0, toCss(shade(metal, 0.28)))
  right.addColorStop(0.5, toCss(metal))
  right.addColorStop(1, toCss(shade(metal, -0.44)))
  ctx.fillStyle = right
  ctx.fillRect(w - t, t, t, h - t)

  for (let x = FRAME_JOINT; x < w - FRAME_JOINT / 2; x += FRAME_JOINT) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)'
    ctx.fillRect(x, 0, 1, t)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
    ctx.fillRect(x + 1, 0, 0.7, t)
  }
  for (let y = t + FRAME_JOINT; y < h - FRAME_JOINT / 2; y += FRAME_JOINT) {
    for (const x of [0, w - t]) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)'
      ctx.fillRect(x, y, t, 1)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.fillRect(x, y + 1, t, 0.7)
    }
  }

  // The field sits a little below the rails, so every wall shades it.
  let band = ctx.createLinearGradient(t, 0, t + FRAME_SHADOW, 0)
  band.addColorStop(0, 'rgba(0, 0, 0, 0.5)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(t, t, FRAME_SHADOW, h - t)

  band = ctx.createLinearGradient(w - t, 0, w - t - FRAME_SHADOW, 0)
  band.addColorStop(0, 'rgba(0, 0, 0, 0.5)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(w - t - FRAME_SHADOW, t, FRAME_SHADOW, h - t)

  band = ctx.createLinearGradient(0, t, 0, t + FRAME_SHADOW)
  band.addColorStop(0, 'rgba(0, 0, 0, 0.5)')
  band.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = band
  ctx.fillRect(t, t, w - t * 2, FRAME_SHADOW)

  // The neon line runs just inside the rail, so it is not half hidden.
  const inset = t - 1
  const trace = () => {
    ctx.beginPath()
    ctx.moveTo(inset, h)
    ctx.lineTo(inset, inset)
    ctx.lineTo(w - inset, inset)
    ctx.lineTo(w - inset, h)
  }
  ctx.save()
  ctx.shadowColor = rgba(neon, 0.9)
  ctx.shadowBlur = 6 * scale
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.strokeStyle = toCss(shade(neon, 0.18))
  trace()
  ctx.stroke()
  ctx.restore()

  ctx.lineWidth = 0.8
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
  trace()
  ctx.stroke()

  const block = (x: number, y: number) => {
    const size = t + FRAME_CAP * 2
    const body = ctx.createLinearGradient(x, y, x + size, y + size)
    body.addColorStop(0, toCss(shade(metal, 0.46)))
    body.addColorStop(0.5, toCss(shade(metal, 0.06)))
    body.addColorStop(1, toCss(shade(metal, -0.46)))
    roundRectPath(ctx, x, y, size, size, 4)
    ctx.fillStyle = body
    ctx.fill()
    roundRectPath(ctx, x + 0.5, y + 0.5, size - 1, size - 1, 3.5)
    ctx.lineWidth = 1
    ctx.strokeStyle = rgba(shade(metal, -0.7), 0.95)
    ctx.stroke()

    const cx = x + size / 2
    const cy = y + size / 2
    const stud = ctx.createRadialGradient(cx - 1, cy - 1, 0.4, cx, cy, 2.8)
    stud.addColorStop(0, toCss(shade(neon, 0.65)))
    stud.addColorStop(1, toCss(shade(neon, -0.3)))
    ctx.beginPath()
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2)
    ctx.fillStyle = stud
    ctx.fill()
  }

  // The two top corners and the two open ends at the bottom.
  block(-FRAME_CAP, -FRAME_CAP)
  block(w - t - FRAME_CAP, -FRAME_CAP)
  block(-FRAME_CAP, h - t - FRAME_CAP)
  block(w - t - FRAME_CAP, h - t - FRAME_CAP)

  ctx.lineWidth = 1
  ctx.strokeStyle = rgba(shade(metal, -0.72), 0.9)
  ctx.beginPath()
  ctx.moveTo(0.5, h)
  ctx.lineTo(0.5, 0.5)
  ctx.lineTo(w - 0.5, 0.5)
  ctx.lineTo(w - 0.5, h)
  ctx.stroke()
}

/**
 * Returns the texture key of the frame skin. The render scale is part of
 * the key, because a texture painted for one scale must not be reused for
 * another.
 */
export function ensureFrameSkin(
  scene: Phaser.Scene,
  width: number,
  height: number,
  wall: number,
  metal: number,
  neon: number,
): string {
  const key = 'field-frame-' + getRenderScale().toFixed(3)
  paintTexture(
    scene,
    key,
    width,
    height,
    (ctx) => paintFrame(ctx, width, height, wall, metal, neon),
    FRAME_PAD,
  )
  return key
}

/** Returns the texture key of a brick skin, painting it the first time. */
export function ensureBrickSkin(
  scene: Phaser.Scene,
  variant: string,
  base: number,
  skin: BrickSkin,
): string {
  const key = 'brick-' + variant
  paintTexture(scene, key, BRICK_W, BRICK_H, (ctx) =>
    paintBrick(ctx, BRICK_W, BRICK_H, base, skin),
  )
  return key
}

/**
 * Returns the texture key of a paddle skin. The width is part of the key, so
 * a caller that can ask for many widths should round them itself.
 */
export function ensurePaddleSkin(
  scene: Phaser.Scene,
  base: number,
  designWidth: number,
): string {
  const width = Math.max(PADDLE_H, Math.round(designWidth))
  const key = 'paddle-' + base.toString(16) + '-' + width
  paintTexture(scene, key, width, PADDLE_H, (ctx) =>
    paintPaddle(ctx, width, PADDLE_H, base),
  )
  return key
}

/** Frees a skin. The texture manager outlives a scene, so nothing else will. */
export function dropSkin(scene: Phaser.Scene, key: string): void {
  if (scene.textures.exists(key)) scene.textures.remove(key)
}
