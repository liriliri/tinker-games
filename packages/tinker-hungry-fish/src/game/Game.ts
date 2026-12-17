import { SPECIES, speciesAt, type Species } from './species'
import * as T from 'three'
import clamp from 'licia/clamp'
import { swimmer } from './swimmer'
import { reef } from './reef'

export const GOAL = 100
const START = 14
function sizeOf(length: number) {
  return 0.12 + length * 0.016
}
const MARKER = new T.ConeGeometry(0.114, 0.19, 3)
const RED = new T.MeshBasicMaterial({ color: 0xff344e })
export class Game {
  scene = new T.Scene()
  camera = new T.OrthographicCamera(-8, 8, 5, -5, 0.1, 30)
  hero = swimmer(speciesAt(START))
  beacon = new T.Mesh(MARKER, new T.MeshBasicMaterial({ color: 0xffe568 }))
  species = speciesAt(START)
  onEvolve?: (kind: Species) => void
  aura = new T.Mesh(
    new T.TorusGeometry(1.34, 0.035, 8, 48),
    new T.MeshBasicMaterial({
      color: 0xcaffff,
      transparent: true,
      opacity: 0.8,
    }),
  )
  drift = reef(this.scene)
  school = Array.from({ length: 20 }, (_, i) => {
    const model = swimmer()
    const warning = new T.Mesh(MARKER, RED)
    warning.rotation.z = Math.PI
    this.scene.add(model.root, warning)
    return {
      ...model,
      kind: speciesAt(START),
      warning,
      index: i,
      length: 0,
      speed: 0,
      base: 0,
    }
  })
  length = START
  combo = 0
  comboTime = 0
  score = 0
  onBite?: (points: number, gain: number) => void
  get won() {
    return this.length >= GOAL
  }
  get density() {
    return clamp(
      Math.round((this.width * 1.8) / (1 + this.length / 140)),
      6,
      this.school.length,
    )
  }
  width = 8
  lives = 3
  eaten = 0
  shield = 0
  time = 0
  keys = new Set<string>()
  private step = new T.Vector2()
  target = new T.Vector2()
  constructor() {
    this.camera.position.z = 10
    this.beacon.rotation.z = Math.PI
    this.scene.add(this.hero.root, this.beacon)
    this.hero.root.add(this.aura)
  }
  resize() {
    this.width = (5 * innerWidth) / innerHeight
    this.camera.left = -this.width
    this.camera.right = this.width
    this.camera.updateProjectionMatrix()
  }
  spawn(f: (typeof this.school)[number], initial = false) {
    const dir = Math.random() < 0.5 ? 1 : -1
    const danger = f.index % 4 === 0
    const ratio = danger
      ? 1.14 + Math.random() * 0.65
      : 0.46 + Math.random() * 0.44
    const minimum =
      f.index === 0 ? SPECIES.puffer.min : danger ? SPECIES.butterfly.min : 1
    f.length = clamp(Math.round(this.length * ratio), minimum, GOAL - 1)
    f.kind = speciesAt(f.length)
    f.change(f.kind)
    const size = sizeOf(f.length)
    f.speed =
      SPECIES[f.kind].speed *
      dir *
      (1.45 + Math.random() * 1.55) *
      (danger ? 0.84 : 1)
    f.face(dir)
    f.root.scale.setScalar(size)
    const edge = this.width + size * 1.4
    f.warning.visible = false
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = initial ? (Math.random() * 2 - 1) * this.width : -dir * edge
      f.base = (Math.random() - 0.5) * (7 - size)
      const y = f.base + this.offset(f)
      f.root.position.set(x, y, 0)
      if (initial && Math.hypot(x, y) < size + 1) continue
      const crowded = this.school.some((other) => {
        if (
          other === f ||
          (initial ? other.index >= f.index : !other.root.visible)
        )
          return false
        const p = other.root.position
        return (
          Math.hypot(x - p.x, (y - p.y) * 1.5) <
          size + sizeOf(other.length) + 0.4
        )
      })
      if (!crowded) return
    }
    f.root.position.x = -dir * edge
  }
  offset(f: (typeof this.school)[number]) {
    const { wave, rate } = SPECIES[f.kind]
    return wave * Math.sin(f.index + this.time * rate)
  }
  reset() {
    this.species = speciesAt(START)
    this.hero.change(this.species)
    this.length = START
    this.combo = this.comboTime = this.score = 0
    this.hero.face(1)
    this.hero.root.scale.setScalar(sizeOf(START))
    this.lives = 3
    this.eaten = 0
    this.shield = 2
    this.target.set(0, 0)
    this.hero.root.position.set(0, 0, 1.25)
    this.school.forEach((f) => {
      this.spawn(f, true)
      f.root.visible = f.index < this.density
    })
  }
  update(dt: number, intro: boolean) {
    this.time += dt
    this.drift(dt, this.width, this.hero.root.position, intro)
    const { root: body } = this.hero

    this.beacon.visible = !intro
    if (intro) {
      this.hero.animate(this.time, true, dt)
      this.aura.visible = false
      body.scale.setScalar(Math.min(2.04, this.width * 0.69))
      body.position.set(0.22, 0.87 + 0.11 * Math.sin(this.time * 2), 0)
      this.school.forEach((f) => {
        f.root.visible = f.warning.visible = false
      })
      return
    }
    const size = sizeOf(this.length)
    this.comboTime = Math.max(0, this.comboTime - dt)
    if (!this.comboTime) this.combo = 0
    this.shield = Math.max(0, this.shield - dt)
    this.aura.visible = this.shield > 0
    const pos = body.position
    const held = (key: string) => Number(this.keys.has('Arrow' + key))
    if (this.keys.size)
      this.target.set(
        pos.x + held('Right') - held('Left'),
        pos.y + held('Up') - held('Down'),
      )
    const limit = Math.max(0, this.width - size * 0.85)
    this.target.x = clamp(this.target.x, -limit, limit)
    this.target.y = clamp(this.target.y, -4 + size * 0.6, 3.85 - size * 0.6)
    const step = this.step
      .set(this.target.x - pos.x, this.target.y - pos.y)
      .clampLength(0, 6 * dt)
    pos.x += step.x
    pos.y += step.y
    this.beacon.position.set(
      pos.x,
      pos.y + size * (SPECIES[this.species].height + 0.3) + 0.16,
      2,
    )
    if (this.keys.size) this.target.set(pos.x, pos.y)
    this.hero.animate(
      this.time,
      false,
      dt,
      step.x,
      step.y / Math.max(0.001, dt),
    )
    for (const [i, f] of this.school.entries()) {
      const p = f.root.position
      if (!f.root.visible) {
        if (i >= this.density) continue
        this.spawn(f)
        f.root.visible = true
      }
      const other = sizeOf(f.length)
      f.animate(
        this.time + i,
        false,
        dt,
        0,
        SPECIES[f.kind].wave * Math.cos(i + this.time * SPECIES[f.kind].rate),
      )
      p.x += f.speed * dt
      p.y = f.base + this.offset(f)
      if (p.x * Math.sign(f.speed) > this.width + other * 1.4) {
        f.root.visible = f.warning.visible = false
        continue
      }
      f.warning.visible = f.length > this.length
      f.warning.position.set(
        p.x,
        p.y + other * (SPECIES[f.kind].height + 0.3) + 0.17,
        0.95,
      )
      if (
        Math.hypot(
          (p.x - pos.x) / (0.83 * (size + other)),
          (p.y - pos.y) /
            (size * SPECIES[this.species].height +
              other * SPECIES[f.kind].height),
        ) > 1
      )
        continue
      if (f.length < this.length) {
        const gain = Math.min(
          GOAL - this.length,
          Math.ceil(3 * (f.length / this.length) ** 2),
        )
        this.length += gain
        const kind = speciesAt(this.length)
        if (kind !== this.species) {
          this.species = kind
          this.hero.change(kind)
          this.shield = Math.max(1.2, this.shield)
          this.onEvolve?.(kind)
        }
        this.eaten++
        this.combo = Math.min(5, this.combo + 1)
        this.comboTime = 2.4
        const points = this.combo * f.length
        this.score += points
        this.onBite?.(points, gain)
      } else if (f.length > this.length && !this.shield) {
        this.lives--
        this.shield = 2
        this.combo = this.comboTime = 0
        this.onBite?.(0, 0)
      } else continue
      f.root.visible = f.warning.visible = false
      if (this.won || !this.lives) break
    }
    body.scale.setScalar(sizeOf(this.length))
  }
}
