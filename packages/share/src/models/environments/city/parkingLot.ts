import * as THREE from 'three'
import { createInstance, defineModel } from '../../defineModel'
import { stationWagon } from '../../vehicles/traffic/stationWagon'
import { crossoverSuv } from '../../vehicles/traffic/crossoverSuv'
import { cargoVan } from '../../vehicles/traffic/cargoVan'
import { Kit } from '../../../lib/models/kit'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { makeRng } from '../../../lib/textures/noise'
import models from './models'

export interface ParkingLotOptions {
  /** Width along X in metres, at least 4.35. Defaults to 30. */
  width?: number
  /** Depth along Z in metres, at least 17. Defaults to 18. */
  depth?: number
  detail?: 'high' | 'low'
}

export const parkingFootprint = { width: 30, depth: 18 }
const bayWidth = 2.85
const minWidth = bayWidth + 1.5
const minDepth = 17

function parkingLayout({
  width = parkingFootprint.width,
  depth = parkingFootprint.depth,
}: ParkingLotOptions) {
  if (!Number.isFinite(width) || width < minWidth) {
    throw new RangeError('Parking lot width must be at least 4.35 metres')
  }
  if (!Number.isFinite(depth) || depth < minDepth) {
    throw new RangeError('Parking lot depth must be at least 17 metres')
  }
  const bays = Math.floor((width - 1.5) / bayWidth + Number.EPSILON)
  const aisleCount = Math.floor(depth / minDepth)
  const aisleDepth = depth / aisleCount
  return {
    width,
    depth,
    bays,
    bayX: (j: number) => (j - (bays - 1) / 2) * bayWidth,
    aisleCenters: Array.from(
      { length: aisleCount },
      (_, i) => (i - (aisleCount - 1) / 2) * aisleDepth,
    ),
    rowOffset: (aisleDepth - parkingFootprint.depth) / 2,
  }
}

type ParkingLayout = ReturnType<typeof parkingLayout>
const colors = [
  0xecebe4, 0x306887, 0xa9352a, 0x474e58, 0xb8bec5, 0xe3a53d, 0x244638,
]
const vehicles = [stationWagon, crossoverSuv, cargoVan]

function fillLot({ bays, bayX, aisleCenters, rowOffset }: ParkingLayout) {
  const rng = makeRng(Math.floor(Math.random() * 0x100000000))
  const capacity = bays * aisleCenters.length * 2
  // Averaging independent draws makes half-full lots the most common.
  let remaining = Math.floor(((rng() + rng()) / 2) * capacity)
  const cars = []
  for (let row = 0; row < aisleCenters.length * 2; row++) {
    const center = aisleCenters[Math.floor(row / 2)]
    const side = row % 2 ? 1 : -1
    for (let j = 0; j < bays; j++) {
      // Sample without replacement so even a busy lot has a free bay.
      if (rng() * (capacity - row * bays - j) >= remaining) continue
      remaining--
      const type = rng()
      const x = bayX(j) + rng.range(-0.1, 0.1)
      const z = center + side * (5.65 + rowOffset) + rng.range(-0.12, 0.12)
      const angle =
        ((row % 2) + (rng() < 0.35 ? 1 : 0)) * Math.PI + rng.range(-0.03, 0.03)
      cars.push({
        kind: type < 0.55 ? 0 : type < 0.88 ? 1 : 2,
        matrix: new THREE.Matrix4()
          .makeRotationY(angle)
          .setPosition(x, 0.12, z),
        color: new THREE.Color(rng.pick(colors)),
      })
    }
  }
  return cars
}

type ParkedCar = ReturnType<typeof fillLot>[number]

// Bake the stationary wheels and body into two draws per vehicle type.
// Only the painted surfaces take the per-instance colour.
function parkedCars(
  model: typeof stationWagon,
  instances: ParkedCar[],
  group: THREE.Group,
) {
  if (!instances.length) return
  const car = model.create({ detail: 'low', color: 0xffffff })
  const parts = [[], []] as number[][]
  const normals: number[][] = [[], []]
  const tints: number[] = []
  const uvs: number[] = []
  let wheelMap: THREE.Texture | null = null
  car.root.updateMatrixWorld()
  car.root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return
    const geo = mesh.geometry.index
      ? mesh.geometry.toNonIndexed()
      : mesh.geometry.clone()
    geo.applyMatrix4(mesh.matrixWorld)
    const { position, normal } = geo.attributes
    const ranges = Array.isArray(mesh.material)
      ? geo.groups
      : [{ start: 0, count: position.count, materialIndex: 0 }]
    for (const range of ranges) {
      const mat = Array.isArray(mesh.material)
        ? mesh.material[range.materialIndex]
        : mesh.material
      const layer =
        mat instanceof THREE.MeshPhysicalMaterial && mat.clearcoat > 0 ? 1 : 0
      for (let i = range.start; i < range.start + range.count; i++) {
        parts[layer].push(position.getX(i), position.getY(i), position.getZ(i))
        normals[layer].push(normal.getX(i), normal.getY(i), normal.getZ(i))
        if (!layer) {
          tints.push(mat.color.r, mat.color.g, mat.color.b)
          if (mat.map) {
            wheelMap = mat.map
            const uv = geo.attributes.uv
            uvs.push(uv.getX(i), uv.getY(i))
          } else {
            // White texel in the wheel map preserves baked vertex colours.
            uvs.push(0.04, 0.04)
          }
        }
      }
    }
    geo.dispose()
  })
  car.dispose()
  parts.forEach((vertices, layer) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(normals[layer], 3),
    )
    if (!layer) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    }
    const cars = new THREE.InstancedMesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: !layer,
        map: layer ? null : wheelMap,
        roughness: layer ? 0.35 : 0.62,
      }),
      instances.length,
    )
    instances.forEach(({ matrix, color }, i) => {
      cars.setMatrixAt(i, matrix)
      if (layer) cars.setColorAt(i, color)
    })
    cars.castShadow = cars.receiveShadow = true
    group.add(cars)
  })
}

// Keep the asphalt texture shared. The flat slab only needs two triangles;
// contact shadows under parked cars are drawn by a single instanced decal mesh.
function parkingSurface({ width, depth }: ParkingLayout) {
  return new THREE.PlaneGeometry(width, depth)
}

let carShadowTexture: ReturnType<typeof drawCanvasTexture> | undefined

function getCarShadowTexture(): ReturnType<typeof drawCanvasTexture> {
  if (carShadowTexture) return carShadowTexture
  carShadowTexture = drawCanvasTexture('trackside/parking/carShadow', 64, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(0, 0, 0, 0.72)')
    g.addColorStop(0.55, 'rgba(0, 0, 0, 0.42)')
    g.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.scale(1, h / w)
    ctx.translate(-w / 2, -h / 2)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  })
  return carShadowTexture
}

function carShadows(cars: ParkedCar[]): THREE.InstancedMesh {
  const geo = new THREE.PlaneGeometry(2.9, 6.0)
  geo.rotateX(-Math.PI / 2)
  const mat = new THREE.MeshBasicMaterial({
    map: getCarShadowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const mesh = new THREE.InstancedMesh(geo, mat, cars.length)
  const m = new THREE.Matrix4()
  cars.forEach(({ matrix }, i) => {
    m.copy(matrix)
    m.elements[13] = 0.125
    mesh.setMatrixAt(i, m)
  })
  mesh.instanceMatrix.needsUpdate = true
  return mesh
}

// Paint in metres, with +Z down the canvas. Keep markings flush at grazing angles.
function asphaltMap({
  width,
  depth,
  bays,
  bayX,
  aisleCenters,
  rowOffset,
}: ParkingLayout) {
  const pixelsPerMetre = Math.min(48, 4096 / Math.max(width, depth))
  return drawCanvasTexture(
    `trackside/parking/${width}x${depth}`,
    Math.max(1, Math.round(width * pixelsPerMetre)),
    Math.max(1, Math.round(depth * pixelsPerMetre)),
    (ctx, w, h) => {
      const rng = makeRng(765)
      ctx.translate(w / 2, h / 2)
      ctx.scale(w / width, h / depth)
      ctx.fillStyle = '#505459'
      ctx.fillRect(-width / 2, -depth / 2, width, depth)
      aisleCenters.forEach((center, aisle) => {
        ctx.save()
        ctx.translate(0, center)
        const white = '#eae8d9'
        for (const side of [-1, 1]) {
          ctx.save()
          ctx.scale(1, side)
          for (const z of [0.76, 2.16]) {
            const track = ctx.createLinearGradient(0, z - 0.55, 0, z + 0.55)
            track.addColorStop(0, '#16182000')
            track.addColorStop(0.5, '#16182042')
            track.addColorStop(1, '#16182000')
            ctx.fillStyle = track
            ctx.fillRect(-width / 2, z - 0.55, width, 1.1)
          }
          ctx.fillStyle = white
          ctx.save()
          ctx.translate(0, rowOffset)
          for (let j = 0; j <= bays; j++) {
            const x = (j - bays / 2) * bayWidth
            ctx.fillRect(x - 0.055, 2.94, 0.11, 5.55)
            ctx.fillRect(x - 0.31, 2.94, 0.62, 0.11)
          }
          ctx.fillRect(
            -(bays * bayWidth) / 2 - 0.05,
            8.4,
            bays * bayWidth + 0.1,
            0.1,
          )
          ctx.restore()
          // Opposing arrows on the two-way aisle.
          ctx.scale(side, 1)
          const arrows = Math.floor((width / 2 - 1.35) / 10)
          for (let i = -arrows; i <= arrows; i++) {
            const x = i * 10
            ctx.fillRect(x - 1.24, 1.34, 1.7, 0.23)
            ctx.beginPath()
            ctx.moveTo(x + 1.35, 1.455)
            ctx.lineTo(x + 0.35, 0.91)
            ctx.lineTo(x + 0.35, 2)
            ctx.fill()
          }
          ctx.restore()
        }
        ctx.fillStyle = '#edb94b'
        const dashes = Math.floor((width / 2 - 0.75) / 2.72)
        for (let j = -dashes; j <= dashes; j++)
          ctx.fillRect(j * 2.72 - 0.75, -0.065, 1.5, 0.13)
        ctx.textAlign = 'center'
        ctx.font = 'bold 0.42px sans-serif'
        for (let r = 0; r < 2; r++) {
          for (let j = 0; j < bays; j++) {
            ctx.save()
            ctx.translate(bayX(j), r ? rowOffset : -rowOffset)
            if (r) ctx.rotate(Math.PI)
            ctx.fillStyle = white
            ctx.fillText(
              String(1 + j + bays * (aisle * 2 + r)).padStart(2, '0'),
              0,
              -2.84,
            )
            ctx.restore()
          }
        }
        ctx.restore()
      })
      const image = ctx.getImageData(0, 0, w, h)
      for (let i = 0; i < image.data.length; i += 4) {
        const grain = (rng() + rng() - 1) * 30
        for (let k = 0; k < 3; k++) image.data[i + k] += grain
      }
      ctx.putImageData(image, 0, 0)
    },
  )
}

function fittings(
  {
    width,
    depth,
    bays,
    bayX,
    aisleCenters,
    rowOffset,
  }: ParkingLayout,
  detail: 'high' | 'low' = 'high',
) {
  const high = detail === 'high'
  const k = new Kit()
  const steel = 0x89939b,
    dark = 0x283039,
    yellow = 0xffb52a,
    white = 0xf5f5eb
  // Leave the slab open on top so only the asphalt writes depth there.
  const slab = { colour: 0x474b50, dispose: true }
  k.add(new THREE.PlaneGeometry(width, depth), { ...slab, rx: Math.PI / 2 })
  for (const side of [-1, 1]) {
    k.add(new THREE.PlaneGeometry(width, 0.12), {
      ...slab,
      y: 0.06,
      z: (side * depth) / 2,
      ry: side > 0 ? 0 : Math.PI,
    })
    k.add(new THREE.PlaneGeometry(depth, 0.12), {
      ...slab,
      y: 0.06,
      x: (side * width) / 2,
      ry: (side * Math.PI) / 2,
    })
    if (high) {
      const curbBlocks = Math.ceil(width / 1.2)
      const curbPitch = width / curbBlocks
      for (let i = 0; i < curbBlocks; i++) {
        k.box(curbPitch - 0.015, 0.175, 0.29, {
          x: (i - (curbBlocks - 1) / 2) * curbPitch,
          y: 0.2,
          z: side * (depth / 2 - 0.145),
          colour: i % 3 ? 0xb9b9b0 : 0xacada6,
        })
      }
      for (const center of aisleCenters) {
        for (let j = 0; j < bays; j++) {
          const x = bayX(j),
            z = center + side * (7.79 + rowOffset)
          k.box(1.66, 0.13, 0.21, { x, y: 0.185, z, colour: dark })
          for (const dx of [-0.62, 0, 0.62]) {
            k.box(0.31, 0.135, 0.216, { x: x + dx, y: 0.187, z, colour: yellow })
          }
        }
      }
    } else {
      // Single continuous curb strip replaces dozens of individual blocks.
      k.box(width, 0.175, 0.29, {
        y: 0.2,
        z: side * (depth / 2 - 0.145),
        colour: 0xb9b9b0,
      })
    }
    // Twin-head luminaires, anchored in the raised edge strip.
    const z = side * (depth / 2 - 0.16),
      x = side * Math.min(4.28, width / 2 - 1.03)
    const poleSides = high ? 12 : 6
    if (high) k.cyl(0.14, 0.48, poleSides, { x, y: 0.52, z, colour: dark })
    k.cyl(0.055, 4.48, poleSides, { x, y: 2.98, z, r2: 0.092, colour: steel })
    k.box(1.76, 0.08, 0.09, { x, y: 5.14, z, colour: steel })
    for (const dx of [-0.83, 0.83]) {
      k.box(0.39, 0.13, 0.86, {
        x: x + dx,
        y: 5.14,
        z: z - side * 0.34,
        colour: dark,
      })
      if (high) {
        k.box(0.33, 0.04, 0.63, {
          x: x + dx,
          y: 5.06,
          z: z - side * 0.41,
          colour: white,
        })
      }
    }
    for (const center of aisleCenters) {
      const sx = side * (width / 2 - 0.39)
      k.cyl(0.065, 2.5, high ? 12 : 5, {
        x: sx,
        y: 1.37,
        z: center + 3.5,
        colour: steel,
      })
      k.box(0.76, 1.03, 0.085, {
        x: sx,
        y: 2.55,
        z: center + 3.5,
        colour: white,
      })
      for (const face of [-1, 1]) {
        k.box(0.68, 0.95, 0.02, {
          x: sx,
          y: 2.55,
          z: center + 3.5 + face * 0.05,
          colour: 0x125dc2,
        })
        if (!high) continue
        const front = center + 3.5 + face * 0.067
        k.box(0.11, 0.66, 0.018, {
          x: sx - face * 0.14,
          y: 2.55,
          z: front,
          colour: white,
        })
        for (const y of [2.54, 2.825])
          k.box(0.27, 0.11, 0.018, {
            x: sx + face * 0.05,
            y,
            z: front,
            colour: white,
          })
        k.box(0.11, 0.175, 0.018, {
          x: sx + face * 0.13,
          y: 2.6825,
          z: front,
          colour: white,
        })
      }
      for (const offset of [-3.12, 3.12]) {
        const z = center + offset
        if (high) k.cyl(0.13, 0.09, 12, { x: sx, y: 0.165, z, colour: dark })
        k.cyl(0.083, 0.88, high ? 12 : 5, { x: sx, y: 0.65, z, colour: yellow })
        if (high) {
          for (const y of [0.71, 0.93])
            k.cyl(0.085, 0.105, 12, { x: sx, y, z, colour: dark })
        }
      }
    }
  }
  const mesh = new THREE.Mesh(
    k.build(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.69 }),
  )
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export const parkingLot = defineModel({
  ...models.parkingLot,
  parameters: {
    width: {
      label: 'Width (m)',
      initial: parkingFootprint.width,
      min: minWidth,
      max: 60,
      step: 0.05,
    },
    depth: {
      label: 'Depth (m)',
      initial: parkingFootprint.depth,
      min: minDepth,
      max: 60,
      step: 0.5,
    },
    detail: {
      label: 'Detail',
      initial: 'High',
      choices: { High: 'high', Low: 'low' },
    },
  },
  create(options: ParkingLotOptions = {}) {
    const layout = parkingLayout(options)
    const detail = options.detail ?? 'high'
    const group = new THREE.Group()
    const cars = fillLot(layout)
    const surface = new THREE.Mesh(
      parkingSurface(layout),
      new THREE.MeshStandardMaterial({
        map: asphaltMap(layout),
        roughness: 0.95,
      }),
    )
    surface.rotation.x = -Math.PI / 2
    surface.position.y = 0.12
    surface.receiveShadow = true
    group.add(surface, fittings(layout, detail))
    if (cars.length) group.add(carShadows(cars))
    vehicles.forEach((model, i) =>
      parkedCars(
        model,
        cars.filter((car) => car.kind === i),
        group,
      ),
    )
    return createInstance(group, {
      origin: 'native',
      owned: (mesh) => [mesh.geometry, mesh.material],
    })
  },
})
