import Phaser from 'phaser'
import { s } from '../../lib/scale'

type ParticleKind = 'shard' | 'spark' | 'ring'

interface Particle {
  kind: ParticleKind
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: number
}

/** Enough for a bomb going off in a full wall, and no more. */
const MAX_PARTICLES = 420
const GRAVITY = 460

/**
 * Short-lived debris, sparks and shockwaves drawn over the field. They are
 * plain data here so the engine never has to know about them.
 */
export class Effects {
  private readonly gfx: Phaser.GameObjects.Graphics
  private particles: Particle[] = []

  constructor(scene: Phaser.Scene) {
    this.gfx = scene.add.graphics()
  }

  shards(x: number, y: number, color: number, count = 8, speed = 150): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const push = speed * (0.4 + Math.random() * 0.8)
      this.add({
        kind: 'shard',
        x,
        y,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push - 40,
        life: 0.45 + Math.random() * 0.3,
        max: 0.75,
        size: 3 + Math.random() * 4,
        color,
      })
    }
  }

  sparks(x: number, y: number, color: number, count = 6): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const push = 90 + Math.random() * 160
      this.add({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push,
        life: 0.2 + Math.random() * 0.2,
        max: 0.4,
        size: 1.5,
        color,
      })
    }
  }

  ring(x: number, y: number, color: number, size = 64): void {
    this.add({
      kind: 'ring',
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0.36,
      max: 0.36,
      size,
      color,
    })
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i]
      particle.life -= dt
      if (particle.life <= 0) {
        this.particles.splice(i, 1)
        continue
      }
      if (particle.kind === 'shard') particle.vy += GRAVITY * dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
    }
  }

  render(): void {
    const gfx = this.gfx
    gfx.clear()

    for (const particle of this.particles) {
      const ratio = particle.life / particle.max
      const x = s(particle.x)
      const y = s(particle.y)

      if (particle.kind === 'shard') {
        const size = s(particle.size * (0.5 + ratio * 0.5))
        gfx.fillStyle(particle.color, ratio)
        gfx.fillRect(x - size / 2, y - size / 2, size, size)
      } else if (particle.kind === 'spark') {
        gfx.lineStyle(Math.max(1, s(particle.size)), particle.color, ratio)
        gfx.lineBetween(x, y, x - particle.vx * 0.035, y - particle.vy * 0.035)
      } else {
        gfx.lineStyle(Math.max(1, s(3) * ratio), particle.color, ratio)
        gfx.strokeCircle(x, y, s(particle.size) * (1 - ratio * 0.85))
      }
    }
  }

  destroy(): void {
    this.gfx.destroy()
    this.particles = []
  }

  private add(particle: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
    this.particles.push(particle)
  }
}
