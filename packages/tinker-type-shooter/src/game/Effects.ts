import Phaser from 'phaser'
import random from 'licia/random'
import {
  BLAST_MAX_SCALE,
  BLAST_SIZE,
  EMP_LIFETIME,
  EMP_RING,
  TEXTURE_PIXEL_RATIO,
} from './constants'
import { drawScale } from './sprites'
import { px, view } from '../lib/scale'

interface Particle {
  image: Phaser.GameObjects.Image
  vx: number
  vy: number
  life: number
  lifetime: number
  spin: number
  size: number
}

interface Blast {
  image: Phaser.GameObjects.Image
  age: number
}

interface EmpWave {
  image: Phaser.GameObjects.Image
  x: number
  y: number
  radius: number
  age: number
  onReach: (radius: number, x: number, y: number) => void
}

const TAU = Math.PI * 2
const PARTICLE_LIFETIME = 0.5
const BLAST_LIFETIME = 1
const DEFAULT_SPREAD = 60

/** Particles, shockwaves and explosions; everything here is cosmetic. */
export class Effects {
  private readonly scene: Phaser.Scene
  private readonly layer: Phaser.GameObjects.Container
  private readonly particles: Particle[] = []
  private readonly pool: Phaser.GameObjects.Image[] = []
  private readonly blasts: Blast[] = []
  private readonly waves: EmpWave[] = []

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Container) {
    this.scene = scene
    this.layer = layer
  }

  burst(
    x: number,
    y: number,
    puffs: number,
    sparks: number,
    spread = DEFAULT_SPREAD,
  ): void {
    for (let i = 0; i < puffs; i++) this.emit('puff', x, y, spread)
    for (let i = 0; i < sparks; i++) this.emit('spark', x, y, spread)
  }

  /** One frame of engine exhaust drifting down from the ship. */
  trail(x: number, y: number): void {
    const image = this.obtain('spark')
    const size = 0.5
    image
      .setPosition(x + random(-0.5, 0.5, true) * px(6), y)
      .setScale((size * view.unit) / TEXTURE_PIXEL_RATIO)
      .setAlpha(0.8)
    this.particles.push({
      image,
      vx: 0,
      vy: px(90),
      life: 0.6,
      lifetime: 0.6,
      spin: 0,
      size,
    })
  }

  blast(x: number, y: number): void {
    const image = this.scene.add.image(x, y, 'blast')
    image.setBlendMode(Phaser.BlendModes.ADD)
    this.layer.add(image)
    this.blasts.push({ image, age: 0 })
  }

  emp(
    x: number,
    y: number,
    radius: number,
    onReach: (radius: number, x: number, y: number) => void,
  ): void {
    const image = this.scene.add.image(x, y, 'emp')
    image.setBlendMode(Phaser.BlendModes.ADD)
    this.layer.add(image)
    this.waves.push({ image, x, y, radius, age: 0, onReach })
  }

  update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i]
      particle.life -= dt
      if (particle.life <= 0) {
        particle.image.setVisible(false)
        this.pool.push(particle.image)
        this.particles.splice(i, 1)
        continue
      }
      particle.image.x += particle.vx * dt
      particle.image.y += particle.vy * dt
      particle.image.rotation += particle.spin * dt
      particle.image.setAlpha(particle.life / particle.lifetime)
    }

    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const blast = this.blasts[i]
      blast.age += dt
      const progress = blast.age / BLAST_LIFETIME
      if (progress >= 1) {
        blast.image.destroy()
        this.blasts.splice(i, 1)
        continue
      }
      blast.image
        .setScale(
          drawScale(
            blast.image.texture,
            BLAST_SIZE * Math.min(progress * BLAST_MAX_SCALE, BLAST_MAX_SCALE),
          ),
        )
        .setAlpha(1 - progress)
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const wave = this.waves[i]
      wave.age += dt
      const progress = Math.min(wave.age / EMP_LIFETIME, 1)
      const radius = wave.radius * Math.sqrt(progress)
      wave.onReach(radius, wave.x, wave.y)
      if (progress >= 1) {
        wave.image.destroy()
        this.waves.splice(i, 1)
        continue
      }
      wave.image
        .setScale(radius / (EMP_RING * wave.image.texture.source[0].width))
        .setAlpha(1 - progress)
        .setRotation(Math.sqrt(progress) * TAU)
    }
  }

  resize(): void {
    for (const particle of this.particles) {
      particle.image.setScale((particle.size * view.unit) / TEXTURE_PIXEL_RATIO)
    }
  }

  private emit(texture: string, x: number, y: number, spread: number): void {
    const image = this.obtain(texture)
    const size = random(0.6, 1.2, true)
    image
      .setPosition(x, y)
      .setScale((size * view.unit) / TEXTURE_PIXEL_RATIO)
      .setAlpha(1)
      .setRotation(random(0, TAU, true))
    this.particles.push({
      image,
      vx: random(-spread, spread, true) * view.unit,
      vy: random(-spread, spread, true) * view.unit,
      life: PARTICLE_LIFETIME,
      lifetime: PARTICLE_LIFETIME,
      spin: random(-3, 3, true),
      size,
    })
  }

  private obtain(texture: string): Phaser.GameObjects.Image {
    const image = this.pool.pop() ?? this.scene.add.image(0, 0, texture)
    image
      .setTexture(texture)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(true)
    this.layer.add(image)
    return image
  }
}
