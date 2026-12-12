import Phaser from 'phaser'
import random from 'licia/random'
import { COLORS, TEXTURE_PIXEL_RATIO } from './constants'

type Point = readonly [number, number]
type Draw = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
) => void

const TAU = Math.PI * 2

function css(color: number, alpha = 1): string {
  return `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`
}

function canvas(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: Draw,
): void {
  if (scene.textures.exists(key)) return
  const texture = scene.textures.createCanvas(key, width, height)
  if (!texture) return
  draw(texture.context, texture.width, texture.height)
  texture.refresh()
}

function polygon(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  width: number,
  height: number,
): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => {
    if (i === 0) ctx.moveTo(x * width, y * height)
    else ctx.lineTo(x * width, y * height)
  })
  ctx.closePath()
}

function glowDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
): void {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
  ctx.fill()
}

function drawPuff(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const gradient = ctx.createRadialGradient(
    w / 2,
    h / 2,
    0,
    w / 2,
    h / 2,
    w / 2,
  )
  gradient.addColorStop(0, 'rgba(255,244,214,1)')
  gradient.addColorStop(0.4, css(COLORS.orange, 0.8))
  gradient.addColorStop(1, css(COLORS.red, 0))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)
}

function drawSpark(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  glowDot(ctx, w / 2, h / 2, w / 2, 'rgba(255,255,255,1)')
  glowDot(ctx, w / 2, h / 2, w / 4, css(COLORS.cyan, 0.9))
}

function drawStars(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  for (let i = 0; i < 170; i++) {
    const tint = random(0, 1, true)
    ctx.globalAlpha = random(0.25, 1, true)
    ctx.fillStyle =
      tint < 0.12
        ? css(COLORS.cyan)
        : tint < 0.2
          ? css(COLORS.orange)
          : '#ffffff'
    ctx.beginPath()
    ctx.arc(
      random(0, w, true),
      random(0, h, true),
      random(0.4, 1.6, true),
      0,
      TAU,
    )
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

function drawEmpIcon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const gradient = ctx.createRadialGradient(
    w / 2,
    h / 2,
    0,
    w / 2,
    h / 2,
    w / 2,
  )
  gradient.addColorStop(0, css(COLORS.cyan, 0.85))
  gradient.addColorStop(0.6, css(COLORS.cyan, 0.3))
  gradient.addColorStop(1, css(COLORS.cyan, 0))
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(w / 2, h / 2, w / 2, 0, TAU)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  polygon(
    ctx,
    [
      [0.56, 0.22],
      [0.36, 0.54],
      [0.5, 0.54],
      [0.44, 0.78],
      [0.64, 0.46],
      [0.5, 0.46],
    ],
    w,
    h,
  )
  ctx.fill()
}

function drawPauseIcon(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(w * 0.26, h * 0.22, w * 0.16, h * 0.56)
  ctx.fillRect(w * 0.58, h * 0.22, w * 0.16, h * 0.56)
}

/** Soft glows and HUD glyphs; every ship and effect comes from image files. */
export function createTextures(scene: Phaser.Scene): void {
  const twice = TEXTURE_PIXEL_RATIO
  canvas(scene, 'puff', 32 * twice, 32 * twice, drawPuff)
  canvas(scene, 'spark', 48 * twice, 48 * twice, drawSpark)
  canvas(scene, 'stars', 512, 512, drawStars)
  canvas(scene, 'empIcon', 40 * twice, 40 * twice, drawEmpIcon)
  canvas(scene, 'pauseIcon', 40 * twice, 40 * twice, drawPauseIcon)
}
