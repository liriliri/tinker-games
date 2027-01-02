import * as THREE from 'three'
import { positionWorld, texture, uniform, vec2 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import type { OpponentCar } from '../car/opponents'
import { applyGroundOcclusion } from './trackSkyOcclusion'

const CAR_SIZE = 256
const CAR_CELL = 0.25
const CAR_SPAN = CAR_SIZE * CAR_CELL
const CAR_RADIUS = 3.8

// Exact spa light/near.wgsl rectangular solid-angle plate occlusion at ground (y = 0).
function plateOcclusion(
  qx: number,
  qz: number,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
  height: number,
): number {
  const h = Math.max(height, 0.004)
  const px = qx - cx
  const pz = qz - cz
  const ex0 = (px + hx) / h
  const ez0 = (pz + hz) / h
  const ex1 = (px - hx) / h
  const ez1 = (pz - hz) / h
  const kx0 = 1 / Math.sqrt(1 + ex0 * ex0)
  const kz0 = 1 / Math.sqrt(1 + ez0 * ez0)
  const kx1 = 1 / Math.sqrt(1 + ex1 * ex1)
  const kz1 = 1 / Math.sqrt(1 + ez1 * ez1)
  const s0 = ex0 * kx0 * Math.atan(ez0 * kx0) + ez0 * kz0 * Math.atan(ex0 * kz0)
  const s1 = ex1 * kx1 * Math.atan(ez0 * kx1) + ez0 * kz0 * Math.atan(ex1 * kz0)
  const s2 = ex0 * kx0 * Math.atan(ez1 * kx0) + ez1 * kz1 * Math.atan(ex0 * kz1)
  const s3 = ex1 * kx1 * Math.atan(ez1 * kx1) + ez1 * kz1 * Math.atan(ex1 * kz1)
  return THREE.MathUtils.clamp((s0 - s1 - s2 + s3) / (2 * Math.PI), 0, 1)
}

// 4 chassis plates + 4 wheels (each a narrow contact strip + wider tyre arc),
// matching spa references/spa/src/wgsl/light/near.wgsl.
const CAR_PLATES = [
  [0, 0.62, 0.7, 1.29, 0.14], // undertray / floor
  [0, -1.08, 0.82, 1.22, 0.57], // front/mid chassis
  [0, -2.49, 0.86, 0.31, 0.22], // front wing
  [0, 1.8, 0.88, 0.6, 0.75], // rear diffuser / wing
] as const

const CAR_WHEELS = [
  [-0.8, -1.8, 0.145],
  [0.8, -1.8, 0.145],
  [-0.8, 1.8, 0.19],
  [0.8, 1.8, 0.19],
] as const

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
    const cell = Math.max(0.45, span.x / 2048, span.z / 2048)
    const width = Math.ceil(span.x / cell)
    const height = Math.ceil(span.z / cell)
    const pixels = new Uint8Array(width * height).fill(255)
    const { x: minX, z: minZ } = bounds.min
    for (const { x, z, tx, tz, length, halfWidth } of barriers.segments()) {
      const bx = x + tx * length
      const bz = z + tz * length
      const radius = halfWidth + 3.0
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
          // Exact spa core/barrier.wgsl analytical wall-root skylight occlusion.
          const d = Math.max(0, distance - halfWidth)
          const h = 1.1
          const blocked = 0.5 * (1 - d / Math.hypot(d, h))
          const index = row * width + col
          pixels[index] = Math.min(
            pixels[index],
            Math.round(255 * (1 - blocked)),
          )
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
          // Transform ground delta into car-local space (+Z rear, -Z front, +X right).
          const qx = dx * fz - dz * fx
          const qz = dx * fx + dz * fz
          const sideOut = Math.abs(qx) - 0.95
          const alongOut = Math.abs(qz) - 2.75
          const outMax = Math.max(sideOut, alongOut)
          if (outMax > 1.5) continue
          const outerFade = 1 - THREE.MathUtils.smoothstep(outMax, 0.9, 1.5)
          let open = 1
          for (let p = 0; p < CAR_PLATES.length; p++) {
            const pl = CAR_PLATES[p]
            open *= 1 - plateOcclusion(qx, qz, pl[0], pl[1], pl[2], pl[3], pl[4])
          }
          for (let w = 0; w < CAR_WHEELS.length; w++) {
            const wh = CAR_WHEELS[w]
            const ex = qx - wh[0]
            const ez = qz - wh[1]
            if (ex * ex + ez * ez > 1.6) continue
            open *=
              (1 - plateOcclusion(qx, qz, wh[0], wh[1], wh[2], 0.13, 0.02)) *
              (1 - plateOcclusion(qx, qz, wh[0], wh[1], wh[2], 0.3, 0.2))
          }
          const shade = (1 - open) * outerFade * fade
          const index = row * CAR_SIZE + col
          this.carPixels[index] = Math.min(
            this.carPixels[index],
            Math.round(255 * (1 - shade * 0.92)),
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
