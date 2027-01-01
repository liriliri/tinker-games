import * as THREE from 'three'
import { positionWorld, texture, uniform, vec2 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import type { OpponentCar } from '../car/opponents'
import { applyGroundOcclusion } from './trackSkyOcclusion'

const CAR_SIZE = 192
const CAR_CELL = 0.4
const CAR_SPAN = CAR_SIZE * CAR_CELL
const CAR_RADIUS = 3.5

function visibilityTexture(data: Uint8Array, width: number, height: number) {
  const map = new THREE.DataTexture(data, width, height, THREE.RedFormat)
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

function visibilityAt(
  map: THREE.DataTexture,
  origin: Node<'vec2'>,
  span: Node<'vec2'>,
) {
  const uv = positionWorld.xz.sub(origin).div(span)
  const inside = uv.x
    .greaterThanEqual(0)
    .and(uv.x.lessThanEqual(1))
    .and(uv.y.greaterThanEqual(0))
    .and(uv.y.lessThanEqual(1))
  return inside.select(texture(map, uv).r, 1)
}

/** Static barrier footprints and a camera-local map of moving car footprints. */
export class GroundContactOcclusion {
  private readonly carPixels = new Uint8Array(CAR_SIZE * CAR_SIZE).fill(255)
  private readonly carMap = visibilityTexture(
    this.carPixels,
    CAR_SIZE,
    CAR_SIZE,
  )
  private readonly carOrigin = new THREE.Vector2()
  private readonly forward = new THREE.Vector3()
  private readonly barrierMap: THREE.DataTexture
  private hadCars = false

  constructor(
    track: THREE.Group,
    scenery: THREE.Group,
    barriers: Environment['barrierContacts'],
  ) {
    const bounds = new THREE.Box3().setFromObject(track).expandByScalar(32)
    const span = bounds.getSize(new THREE.Vector3())
    const cell = Math.max(0.85, span.x / 2048, span.z / 2048)
    const width = Math.ceil(span.x / cell)
    const height = Math.ceil(span.z / cell)
    const pixels = new Uint8Array(width * height).fill(255)
    const { x: minX, z: minZ } = bounds.min
    for (const { x, z, tx, tz, length, halfWidth } of barriers.segments()) {
      const bx = x + tx * length
      const bz = z + tz * length
      const radius = halfWidth + 2.4
      const left = Math.max(
        0,
        Math.floor((Math.min(x, bx) - radius - minX) / cell),
      )
      const right = Math.min(
        width - 1,
        Math.floor((Math.max(x, bx) + radius - minX) / cell),
      )
      const top = Math.max(
        0,
        Math.floor((Math.min(z, bz) - radius - minZ) / cell),
      )
      const bottom = Math.min(
        height - 1,
        Math.floor((Math.max(z, bz) + radius - minZ) / cell),
      )
      for (let row = top; row <= bottom; row++) {
        const dz = minZ + (row + 0.5) * cell - z
        for (let col = left; col <= right; col++) {
          const dx = minX + (col + 0.5) * cell - x
          const along = THREE.MathUtils.clamp(dx * tx + dz * tz, 0, length)
          const distance = Math.hypot(dx - tx * along, dz - tz * along)
          const shade =
            1 - THREE.MathUtils.smoothstep(distance, halfWidth, radius)
          const index = row * width + col
          pixels[index] = Math.min(pixels[index], Math.round(255 - 78 * shade))
        }
      }
    }
    this.barrierMap = visibilityTexture(pixels, width, height)
    const barrier = visibilityAt(
      this.barrierMap,
      vec2(minX, minZ),
      vec2(width * cell, height * cell),
    )
    const cars = visibilityAt(
      this.carMap,
      uniform(this.carOrigin),
      vec2(CAR_SPAN),
    )
    // Modulate indirect light through the material AO node. Sun shadows are
    // evaluated by the existing shadow maps.
    applyGroundOcclusion([track, scenery], barrier.mul(cars))
  }

  update(camera: THREE.Vector3, cars: readonly OpponentCar[]): void {
    const minX = Math.floor((camera.x - CAR_SPAN / 2) / CAR_CELL) * CAR_CELL
    const minZ = Math.floor((camera.z - CAR_SPAN / 2) / CAR_CELL) * CAR_CELL
    this.carOrigin.set(minX, minZ)
    this.carPixels.fill(255)
    let stamped = false
    for (const car of cars) {
      const { position, quaternion, visible } = car.model.group
      if (!visible) continue
      const x = position.x - minX
      const z = position.z - minZ
      // Fade the footprint before it reaches the edge of the moving texture.
      const edge = Math.min(x, z, CAR_SPAN - x, CAR_SPAN - z)
      const fade = THREE.MathUtils.smoothstep(edge, CAR_RADIUS, CAR_RADIUS + 6)
      if (fade === 0) continue

      this.forward.set(0, 0, 1).applyQuaternion(quaternion)
      const length = Math.hypot(this.forward.x, this.forward.z) || 1
      const fx = this.forward.x / length
      const fz = this.forward.z / length
      const left = Math.floor((x - CAR_RADIUS) / CAR_CELL)
      const right = Math.floor((x + CAR_RADIUS) / CAR_CELL)
      const top = Math.floor((z - CAR_RADIUS) / CAR_CELL)
      const bottom = Math.floor((z + CAR_RADIUS) / CAR_CELL)
      for (let row = top; row <= bottom; row++) {
        const dz = (row + 0.5) * CAR_CELL - z
        for (let col = left; col <= right; col++) {
          const dx = (col + 0.5) * CAR_CELL - x
          const side = Math.abs(dx * fz - dz * fx)
          const along = Math.abs(dx * fx + dz * fz)
          const shade =
            (1 - THREE.MathUtils.smoothstep(side, 0.58, 1.35)) *
            (1 - THREE.MathUtils.smoothstep(along, 1.65, 2.85))
          const index = row * CAR_SIZE + col
          this.carPixels[index] = Math.min(
            this.carPixels[index],
            Math.round(255 - 145 * shade * fade),
          )
        }
      }
      stamped = true
    }
    if (stamped || this.hadCars) this.carMap.needsUpdate = true
    this.hadCars = stamped
  }

  dispose(): void {
    this.barrierMap.dispose()
    this.carMap.dispose()
  }
}
