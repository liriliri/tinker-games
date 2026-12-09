import Phaser from 'phaser'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../lib/layout'
import { s } from '../lib/scale'
import { mixColor } from '../lib/util'
import { COLORS } from '../ui/constants'

export type BackdropVariant = 'menu' | 'game'

interface BackdropOptions {
  variant?: BackdropVariant
}

interface Bubble {
  x: number
  y: number
  radius: number
  speed: number
  phase: number
}

interface Glow {
  x: number
  y: number
  radius: number
  color: number
  alpha: number
}

/**
 * The menu is a bright blue sky, so its light effects need far more contrast
 * than the deep game backdrop before they show up at all.
 */
interface BackdropPalette {
  top: number
  bottom: number
  bandAlpha: number
  bubbleFill: number
  bubbleStroke: number
  bubbleSpark: number
  glows: Glow[]
}

const PALETTES: Record<BackdropVariant, BackdropPalette> = {
  menu: {
    top: COLORS.skyTop,
    bottom: COLORS.skyBottom,
    bandAlpha: 0.28,
    bubbleFill: 0.22,
    bubbleStroke: 0.45,
    bubbleSpark: 0.8,
    glows: [
      { x: 150, y: 90, radius: 250, color: 0xffffff, alpha: 0.28 },
      { x: 820, y: 140, radius: 210, color: 0xffffff, alpha: 0.22 },
      { x: 700, y: 480, radius: 260, color: 0xbfe8ff, alpha: 0.3 },
      { x: 220, y: 500, radius: 220, color: 0xffffff, alpha: 0.24 },
    ],
  },
  game: {
    top: 0x1c1c9c,
    bottom: 0x6a2fd0,
    bandAlpha: 0.045,
    bubbleFill: 0.1,
    bubbleStroke: 0.35,
    bubbleSpark: 0.55,
    glows: [
      { x: 130, y: 80, radius: 240, color: 0xffffff, alpha: 0.03 },
      { x: 840, y: 120, radius: 200, color: 0x19d3e6, alpha: 0.035 },
      { x: 760, y: 500, radius: 260, color: 0x19d3e6, alpha: 0.03 },
      { x: 180, y: 520, radius: 220, color: 0xffffff, alpha: 0.025 },
    ],
  },
}

const STRIPS = 48
const BUBBLE_COUNT = 18

/**
 * Full-screen backdrop: a vertical gradient with soft light pools and slow
 * rising bubbles. The gradient is drawn as strips because Graphics gradients
 * only exist in the WebGL renderer, and this has to survive a canvas fallback.
 */
export class Backdrop {
  private readonly staticLayer: Phaser.GameObjects.Graphics
  private readonly bubbleLayer: Phaser.GameObjects.Graphics
  private readonly bubbles: Bubble[] = []
  private readonly variant: BackdropVariant

  constructor(scene: Phaser.Scene, options: BackdropOptions = {}) {
    this.variant = options.variant ?? 'game'
    this.staticLayer = scene.add.graphics()
    this.bubbleLayer = scene.add.graphics()
    this.drawStatic()

    for (let i = 0; i < BUBBLE_COUNT; i++) {
      this.bubbles.push({
        x: Math.random() * DESIGN_WIDTH,
        y: Math.random() * DESIGN_HEIGHT,
        radius: 6 + Math.random() * 18,
        speed: 10 + Math.random() * 22,
        phase: Math.random() * Math.PI * 2,
      })
    }
    this.drawBubbles()
  }

  update(delta: number): void {
    const dt = delta / 1000
    for (const bubble of this.bubbles) {
      bubble.y -= bubble.speed * dt
      bubble.phase += dt * 1.2
      if (bubble.y < -bubble.radius * 2) {
        bubble.y = DESIGN_HEIGHT + bubble.radius
        bubble.x = Math.random() * DESIGN_WIDTH
      }
    }
    this.drawBubbles()
  }

  destroy(): void {
    this.staticLayer.destroy()
    this.bubbleLayer.destroy()
    this.bubbles.length = 0
  }

  private drawStatic(): void {
    const palette = PALETTES[this.variant]
    const gfx = this.staticLayer
    gfx.clear()

    const stripHeight = DESIGN_HEIGHT / STRIPS
    for (let i = 0; i < STRIPS; i++) {
      gfx.fillStyle(mixColor(palette.top, palette.bottom, i / (STRIPS - 1)), 1)
      gfx.fillRect(0, s(i * stripHeight), s(DESIGN_WIDTH), s(stripHeight) + 1)
    }

    // Two slanted light bands break up the flat gradient.
    for (const offset of [140, 620]) {
      gfx.fillStyle(0xffffff, palette.bandAlpha)
      gfx.fillPoints(
        [
          new Phaser.Geom.Point(s(offset), 0),
          new Phaser.Geom.Point(s(offset + 150), 0),
          new Phaser.Geom.Point(s(offset - 130), s(DESIGN_HEIGHT)),
          new Phaser.Geom.Point(s(offset - 280), s(DESIGN_HEIGHT)),
        ],
        true,
      )
    }

    for (const glow of palette.glows) {
      this.drawGlow(gfx, glow.x, glow.y, glow.radius, glow.color, glow.alpha)
    }
  }

  /** Stacked translucent discs fake a soft radial light. */
  private drawGlow(
    gfx: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    radius: number,
    color: number,
    alpha: number,
  ): void {
    const steps = 6
    for (let i = 0; i < steps; i++) {
      gfx.fillStyle(color, alpha)
      gfx.fillCircle(s(cx), s(cy), s(radius * (1 - i / (steps + 1))))
    }
  }

  private drawBubbles(): void {
    const palette = PALETTES[this.variant]
    const gfx = this.bubbleLayer
    gfx.clear()
    for (const bubble of this.bubbles) {
      const x = s(bubble.x + Math.sin(bubble.phase) * 8)
      const y = s(bubble.y)
      const r = s(bubble.radius)
      gfx.fillStyle(0xffffff, palette.bubbleFill)
      gfx.fillCircle(x, y, r)
      gfx.lineStyle(Math.max(1, s(1.5)), 0xffffff, palette.bubbleStroke)
      gfx.strokeCircle(x, y, r)
      gfx.fillStyle(0xffffff, palette.bubbleSpark)
      gfx.fillCircle(x - r * 0.35, y - r * 0.35, Math.max(1, r * 0.18))
    }
  }
}
