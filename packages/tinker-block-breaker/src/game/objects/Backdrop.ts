import Phaser from 'phaser'
import { getVisibleArea, getVisibleDesignArea, s } from '../../lib/scale'
import { mixColor } from '../../lib/util'
import { COLORS } from '../../ui/constants'

export type BackdropVariant = 'menu' | 'game'

interface BackdropOptions {
  variant?: BackdropVariant
}

interface Star {
  x: number
  y: number
  radius: number
  alpha: number
  /** How fast it drifts, which also sets how near it seems. */
  speed: number
  phase: number
  tint: number
}

interface BackdropPalette {
  top: number
  bottom: number
  starCount: number
  /** Alpha of each vignette ring; they stack up towards the edge. */
  vignette: number
}

const PALETTES: Record<BackdropVariant, BackdropPalette> = {
  menu: {
    top: COLORS.skyTop,
    bottom: COLORS.skyBottom,
    starCount: 90,
    vignette: 0.07,
  },
  game: {
    top: 0x06040f,
    bottom: 0x130c2e,
    starCount: 70,
    vignette: 0.085,
  },
}

const STRIPS = 48
const VIGNETTE_STEPS = 8
/** Mostly white, with a few cool tints so the field is not flat grey. */
const STAR_TINTS = [0xffffff, 0xffffff, 0xffffff, 0xcfd8ff, 0xd9c8ff]
/** Stars never get near the size of a ball, which is 7 design pixels. */
const MAX_STAR_RADIUS = 1.8

/**
 * Full-screen backdrop: a near black gradient, a sparse field of slow stars
 * and a vignette. It stays desaturated on purpose, so the bricks are the
 * only colourful thing on screen.
 *
 * Everything is painted over the whole canvas, so the sky reaches the edges
 * of the window whatever shape it has.
 */
export class Backdrop {
  private readonly staticLayer: Phaser.GameObjects.Graphics
  private readonly starLayer: Phaser.GameObjects.Graphics
  private readonly stars: Star[] = []
  private readonly variant: BackdropVariant
  private time = 0

  constructor(scene: Phaser.Scene, options: BackdropOptions = {}) {
    this.variant = options.variant ?? 'game'
    // Below the play field, whose layers use small negative depths.
    this.staticLayer = scene.add.graphics().setDepth(-10)
    this.starLayer = scene.add.graphics().setDepth(-10)
    this.drawStatic()

    const palette = PALETTES[this.variant]
    const area = getVisibleDesignArea()
    for (let i = 0; i < palette.starCount; i++) {
      this.stars.push({
        x: area.x + Math.random() * area.width,
        y: area.y + Math.random() * area.height,
        radius: 0.5 + Math.random() * (MAX_STAR_RADIUS - 0.5),
        alpha: 0.25 + Math.random() * 0.6,
        speed: 2 + Math.random() * 6,
        phase: Math.random() * Math.PI * 2,
        tint: STAR_TINTS[i % STAR_TINTS.length],
      })
    }
    this.drawStars()
  }

  update(delta: number): void {
    const dt = delta / 1000
    this.time += dt
    const area = getVisibleDesignArea()

    for (const star of this.stars) {
      star.x -= star.speed * dt
      if (star.x < area.x - 4) {
        star.x = area.x + area.width + 4
        star.y = area.y + Math.random() * area.height
      }
    }
    this.drawStars()
  }

  destroy(): void {
    this.staticLayer.destroy()
    this.starLayer.destroy()
    this.stars.length = 0
  }

  private drawStatic(): void {
    const palette = PALETTES[this.variant]
    const gfx = this.staticLayer
    gfx.clear()

    const area = getVisibleArea()

    // The gradient is drawn as strips because Graphics gradients only exist
    // in the WebGL renderer, and this has to survive a canvas fallback.
    const stripHeight = area.height / STRIPS
    for (let i = 0; i < STRIPS; i++) {
      gfx.fillStyle(mixColor(palette.top, palette.bottom, i / (STRIPS - 1)), 1)
      gfx.fillRect(
        area.x,
        area.y + i * stripHeight,
        area.width,
        stripHeight + 1,
      )
    }

    // Rings of black, each one reaching less far in than the last, so the
    // darkness builds up towards the edge and the corners go darkest.
    const depth = Math.min(area.width, area.height) * 0.3
    for (let i = 0; i < VIGNETTE_STEPS; i++) {
      const inset = depth * (1 - i / VIGNETTE_STEPS)
      gfx.fillStyle(0x000000, palette.vignette)
      gfx.fillRect(area.x, area.y, area.width, inset)
      gfx.fillRect(area.x, area.y + area.height - inset, area.width, inset)
      gfx.fillRect(area.x, area.y, inset, area.height)
      gfx.fillRect(area.x + area.width - inset, area.y, inset, area.height)
    }
  }

  private drawStars(): void {
    const gfx = this.starLayer
    gfx.clear()

    for (const star of this.stars) {
      const x = s(star.x)
      const y = s(star.y)
      const radius = Math.max(1, s(star.radius))
      const twinkle = 0.6 + 0.4 * Math.sin(this.time * 1.3 + star.phase)

      // The nearer stars carry a faint halo, which reads as depth without
      // ever growing big enough to be taken for a ball.
      if (star.radius > 1.2) {
        gfx.fillStyle(star.tint, star.alpha * twinkle * 0.16)
        gfx.fillCircle(x, y, radius * 2.6)
      }
      gfx.fillStyle(star.tint, star.alpha * twinkle)
      gfx.fillCircle(x, y, radius)
    }
  }
}
