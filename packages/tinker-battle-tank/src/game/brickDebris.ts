import { createBrickMaps } from 'tinker-share/textures/materials/brick'
import * as THREE from 'three'
import random from 'licia/random'
import type { Direction } from './types'
import { createBrickMaterial } from './models/brick'

const MAX_DEBRIS = 96
const PIECES_PER_BRICK = 2
/** Gravity in world units / s². */
const GRAVITY = -22
/** Fade-out window at end of life (seconds). */
const FADE_TAIL = 0.9

interface DebrisPiece {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  ax: number
  ay: number
  az: number
  sc: number
  sx: number
  sy: number
  sz: number
  life: number
  age: number
  rest: boolean
  r: number
  g: number
  b: number
}

function directionKick(direction: Direction): { dx: number; dz: number } {
  switch (direction) {
    case 'up':
      return { dx: 0, dz: -1 }
    case 'down':
      return { dx: 0, dz: 1 }
    case 'left':
      return { dx: -1, dz: 0 }
    default:
      return { dx: 1, dz: 0 }
  }
}

/**
 * Instanced brick chips that fly out, bounce on the deck, then sink/fade.
 * Uses the same clay maps as wall bricks; tint matches the destroyed cell.
 */
export class BrickDebrisSystem {
  private readonly mesh: THREE.InstancedMesh
  private readonly maps = createBrickMaps(64)
  private readonly pieces: DebrisPiece[] = []
  private readonly matrix = new THREE.Matrix4()
  private readonly position = new THREE.Vector3()
  private readonly scale = new THREE.Vector3()
  private readonly quaternion = new THREE.Quaternion()
  private readonly euler = new THREE.Euler()
  private readonly color = new THREE.Color()
  private groundY = 0

  constructor(private readonly scene: THREE.Scene) {
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    geometry.setAttribute('uv2', geometry.attributes.uv.clone())
    const material = createBrickMaterial(this.maps)
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_DEBRIS)
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.scene.add(this.mesh)
  }

  setGroundY(y: number) {
    this.groundY = y
  }

  /**
   * `wx`/`wz` are world centres of the destroyed brick cell.
   * `direction` is the bullet facing so chunks kick along the shot.
   * `tint` matches the wall brick's instanceColor.
   */
  spawn(
    wx: number,
    wz: number,
    direction: Direction,
    tint: { r: number; g: number; b: number },
  ) {
    const { dx, dz } = directionKick(direction)
    for (let i = 0; i < PIECES_PER_BRICK; i += 1) {
      if (this.pieces.length >= MAX_DEBRIS) this.pieces.shift()
      // ~1/5–1/3 of a quarter-cell brick (BRICK_SIZE ≈ 0.25).
      const sc = random(0.04, 0.07, true)
      const jitter = random(0.92, 1.05, true)
      this.pieces.push({
        x: wx + random(-0.06, 0.06, true),
        y: this.groundY + random(0.06, 0.18, true),
        z: wz + random(-0.06, 0.06, true),
        vx: dx * random(0.9, 2.4, true) + random(-0.9, 0.9, true),
        vy: random(1.4, 3.2, true),
        vz: dz * random(0.9, 2.4, true) + random(-0.9, 0.9, true),
        rx: random(0, Math.PI * 2, true),
        ry: random(0, Math.PI * 2, true),
        rz: random(0, Math.PI * 2, true),
        ax: random(-10, 10, true),
        ay: random(-10, 10, true),
        az: random(-10, 10, true),
        sc,
        sx: random(0.9, 1.35, true),
        sy: random(0.45, 0.8, true),
        sz: random(0.7, 1.15, true),
        life: random(1.8, 3.2, true),
        age: 0,
        rest: false,
        r: tint.r * jitter,
        g: tint.g * jitter,
        b: tint.b * jitter,
      })
    }
  }

  /** `dt` in milliseconds (matches BattleScene update helpers). */
  update(dt: number) {
    const dtSec = dt / 1000
    const floorY = this.groundY + 0.02
    let write = 0
    for (let i = 0; i < this.pieces.length; i += 1) {
      const d = this.pieces[i]
      d.age += dtSec
      if (d.age >= d.life) continue

      if (!d.rest) {
        d.vy += GRAVITY * dtSec
        d.x += d.vx * dtSec
        d.y += d.vy * dtSec
        d.z += d.vz * dtSec
        d.rx += d.ax * dtSec
        d.ry += d.ay * dtSec
        d.rz += d.az * dtSec
        if (d.y < floorY) {
          d.y = floorY
          if (Math.abs(d.vy) < 1.2) {
            d.rest = true
            d.vx = 0
            d.vz = 0
            d.ax *= 0.2
            d.ay *= 0.2
            d.az *= 0.2
          } else {
            d.vy = -d.vy * 0.28
            d.vx *= 0.5
            d.vz *= 0.5
            d.ax *= 0.5
            d.az *= 0.5
          }
        }
      }

      const fade = Math.min(1, (d.life - d.age) / FADE_TAIL)
      const sink = (1 - fade) * d.sc * 0.45
      this.euler.set(d.rx, d.ry, d.rz)
      this.quaternion.setFromEuler(this.euler)
      this.position.set(d.x, d.y - sink, d.z)
      this.scale.set(d.sc * d.sx * fade, d.sc * d.sy * fade, d.sc * d.sz * fade)
      this.matrix.compose(this.position, this.quaternion, this.scale)
      this.mesh.setMatrixAt(write, this.matrix)
      this.color.setRGB(d.r, d.g, d.b)
      this.mesh.setColorAt(write, this.color)
      this.pieces[write] = d
      write += 1
    }
    this.pieces.length = write
    this.mesh.count = write
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  clear() {
    this.pieces.length = 0
    this.mesh.count = 0
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.clear()
    this.scene.remove(this.mesh)
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.maps.map.dispose()
    this.maps.roughnessMap.dispose()
    this.maps.aoMap.dispose()
    this.maps.normalMap.dispose()
  }
}
