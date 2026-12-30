import * as THREE from 'three'
import { createInstance, defineModel } from '../../defineModel'
import { stationWagon } from '../../vehicles/traffic/stationWagon'
import { crossoverSuv } from '../../vehicles/traffic/crossoverSuv'
import { cargoVan } from '../../vehicles/traffic/cargoVan'
import { Kit } from '../../../lib/models/kit'
import { drawCanvasTexture } from '../../../lib/textures/canvas'
import { makeRng } from '../../../lib/textures/noise'
import models from './models'

export const parkingFootprint = { width: 30, depth: 18 }
const colors = [
  0xecebe4, 0x306887, 0xa9352a, 0x474e58, 0xb8bec5, 0xe3a53d, 0x244638,
]
const vehicles = [stationWagon, crossoverSuv, cargoVan]
const bayX = (j: number) => (j - 4.5) * 2.85

function fillLot() {
  const rng = makeRng(Math.floor(Math.random() * 0x100000000))
  let remaining = rng.int(14, 19)
  const cars = []
  for (let row = 0; row < 2; row++) {
    for (let j = 0; j < 10; j++) {
      // Sample without replacement so even a busy lot has a free bay.
      if (rng() * (20 - row * 10 - j) >= remaining) continue
      remaining--
      const type = rng()
      const x = bayX(j) + rng.range(-0.1, 0.1)
      const z = (row ? 1 : -1) * 5.65 + rng.range(-0.12, 0.12)
      const angle =
        (row + (rng() < 0.35 ? 1 : 0)) * Math.PI + rng.range(-0.03, 0.03)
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

// Keep the asphalt texture shared. Bake contact shadows into each lot's
// vertex colours so empty bays stay clear without an extra draw call.
function parkingSurface(cars: ParkedCar[]) {
  const { width, depth } = parkingFootprint
  const geometry = new THREE.PlaneGeometry(width, depth, width * 3, depth * 3)
  const position = geometry.getAttribute('position')
  const shade = new Float32Array(position.count * 3).fill(1)
  for (const { matrix } of cars) {
    const x = matrix.elements[12],
      z = matrix.elements[14]
    for (let i = 0; i < position.count; i++) {
      const dx = (position.getX(i) - x) / 1.45
      const dz = (position.getY(i) + z) / 3
      const d = dx * dx + dz * dz
      if (d >= 1) continue
      const value = THREE.MathUtils.smoothstep(d, 0, 1)
      shade.fill(Math.min(shade[i * 3], 0.06 + 0.94 * value), i * 3, i * 3 + 3)
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3))
  return geometry
}

// Paint in metres, with +Z down the canvas. Keep markings flush at grazing angles.
function asphaltMap() {
  return drawCanvasTexture('trackside/parking', 1440, 864, (ctx, w, h) => {
    const rng = makeRng(765)
    ctx.translate(w / 2, h / 2)
    ctx.scale(w / 30, h / 18)
    ctx.fillStyle = '#505459'
    ctx.fillRect(-15, -9, 30, 18)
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
        ctx.fillRect(-15, z - 0.55, 30, 1.1)
      }
      ctx.fillStyle = white
      for (let j = 0; j <= 10; j++) {
        const x = (j - 5) * 2.85
        ctx.fillRect(x - 0.055, 2.94, 0.11, 5.55)
        ctx.fillRect(x - 0.31, 2.94, 0.62, 0.11)
      }
      ctx.fillRect(-14.3, 8.4, 28.6, 0.1)
      // Opposing arrows on the two-way aisle.
      ctx.scale(side, 1)
      for (const x of [-10, 0, 10]) {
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
    for (let j = -5; j <= 5; j++)
      ctx.fillRect(j * 2.72 - 0.75, -0.065, 1.5, 0.13)
    ctx.textAlign = 'center'
    ctx.font = 'bold 0.42px sans-serif'
    for (let r = 0; r < 2; r++) {
      for (let j = 0; j < 10; j++) {
        ctx.save()
        ctx.translate(bayX(j), 0)
        if (r) ctx.rotate(Math.PI)
        ctx.fillStyle = white
        ctx.fillText(String(1 + j + 10 * r).padStart(2, '0'), 0, -2.84)
        ctx.restore()
      }
    }
    const image = ctx.getImageData(0, 0, w, h)
    for (let i = 0; i < image.data.length; i += 4) {
      const grain = (rng() + rng() - 1) * 30
      for (let k = 0; k < 3; k++) image.data[i + k] += grain
    }
    ctx.putImageData(image, 0, 0)
  })
}

function fittings() {
  const k = new Kit()
  const steel = 0x89939b,
    dark = 0x283039,
    yellow = 0xffb52a,
    white = 0xf5f5eb
  // Leave the slab open on top so only the asphalt writes depth there.
  const { width, depth } = parkingFootprint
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
    for (let i = 0; i < 25; i++) {
      k.box(1.185, 0.175, 0.29, {
        x: (i - 12) * 1.2,
        y: 0.2,
        z: side * 8.855,
        colour: i % 3 ? 0xb9b9b0 : 0xacada6,
      })
    }
    for (let j = 0; j < 10; j++) {
      const x = bayX(j),
        z = side * 7.79
      k.box(1.66, 0.13, 0.21, { x, y: 0.185, z, colour: dark })
      for (const dx of [-0.62, 0, 0.62]) {
        k.box(0.31, 0.135, 0.216, { x: x + dx, y: 0.187, z, colour: yellow })
      }
    }
    // Twin-head luminaires, anchored in the raised edge strip.
    const z = side * 8.84,
      x = side * 4.28
    k.cyl(0.14, 0.48, 12, { x, y: 0.52, z, colour: dark })
    k.cyl(0.055, 4.48, 12, { x, y: 2.98, z, r2: 0.092, colour: steel })
    k.box(1.76, 0.08, 0.09, { x, y: 5.14, z, colour: steel })
    for (const dx of [-0.83, 0.83]) {
      k.box(0.39, 0.13, 0.86, {
        x: x + dx,
        y: 5.14,
        z: z - side * 0.34,
        colour: dark,
      })
      k.box(0.33, 0.04, 0.63, {
        x: x + dx,
        y: 5.06,
        z: z - side * 0.41,
        colour: white,
      })
    }
    const sx = side * 14.61
    k.cyl(0.065, 2.5, 12, { x: sx, y: 1.37, z: 3.5, colour: steel })
    k.box(0.76, 1.03, 0.085, { x: sx, y: 2.55, z: 3.5, colour: white })
    for (const face of [-1, 1]) {
      k.box(0.68, 0.95, 0.02, {
        x: sx,
        y: 2.55,
        z: 3.5 + face * 0.05,
        colour: 0x125dc2,
      })
      const front = 3.5 + face * 0.067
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
    for (const z of [-3.12, 3.12]) {
      k.cyl(0.13, 0.09, 12, { x: sx, y: 0.165, z, colour: dark })
      k.cyl(0.083, 0.88, 12, { x: sx, y: 0.65, z, colour: yellow })
      for (const y of [0.71, 0.93])
        k.cyl(0.085, 0.105, 12, { x: sx, y, z, colour: dark })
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
  create() {
    const group = new THREE.Group()
    const cars = fillLot()
    const surface = new THREE.Mesh(
      parkingSurface(cars),
      new THREE.MeshStandardMaterial({
        map: asphaltMap(),
        vertexColors: true,
        roughness: 0.95,
      }),
    )
    surface.rotation.x = -Math.PI / 2
    surface.position.y = 0.12
    surface.receiveShadow = true
    group.add(surface, fittings())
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
